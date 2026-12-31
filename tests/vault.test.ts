/** Encryption, the upgrade of databases made before it, and backups. */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createReminders } from "../backend/reminders.ts";
import { LEFT_OUT, makeBackup, openBackup, restore, TABLES } from "../backend/backup.ts";
import { openDb } from "../backend/db.ts";
import { createService } from "../backend/service.ts";
import { createVault, parseDataKey } from "../backend/vault.ts";
import { buildPlan } from "../engine/plan.ts";
import { catalog, openHousehold } from "../tools/households.ts";

const key = crypto.randomBytes(32), tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "vault-"));

test("a sealed value opens only with its key, its household and its place", () => {
  const v = createVault(key), a = v.newKey("a"), b = v.newKey("b"), x = v.box("a", a).seal({ kg: 70 }, "weigh_ins:1");
  assert.deepEqual(v.box("a", a).open(x, "weigh_ins:1"), { kg: 70 }); assert.notEqual(x, v.box("a", a).seal({ kg: 70 }, "weigh_ins:1"));
  for (const f of [() => v.box("a", a).open(x, "weigh_ins:2"), () => v.box("b", b).open(x, "weigh_ins:1"), () => v.box("b", a), () => createVault(crypto.randomBytes(32)).box("a", a), () => v.box("a", a).open(x.slice(0, -2) + (x.endsWith("AA") ? "BB" : "AA"), "weigh_ins:1")]) assert.throws(f);
  const long = { t: "ñandú ".repeat(3000) }; assert.deepEqual(v.box("a", a).open(v.box("a", a).seal(long, "p"), "p"), long);
  assert.deepEqual(parseDataKey(key.toString("base64")), key); assert.deepEqual(parseDataKey(key.toString("hex")), key); for (const bad of ["", "short", "a".repeat(44)]) assert.throws(() => parseDataKey(bad));
});

/** With spaces, so that it can never turn up by chance inside sealed text. A short name such as "Ana" does. */
const named = <H extends { people: { name: string }[] }>(h: H): H => ({ ...h, people: h.people.map((p) => ({ ...p, name: `${p.name} from before` })) });
test("a database from before the encryption is upgraded whole, and its folder gets a key", async () => {
  const folder = tmp(), dir = path.join(folder, "db"), h = crypto.randomUUID(), p = crypto.randomUUID(), plan = crypto.randomUUID(), house = named(openHousehold("single")), { people, ...settings } = house, { labs: _, logs: __, weighIns: ___, eatenKcal: ____, ...profile } = people[0], day = "2026-12-20";
  const built = buildPlan(catalog, { ...house, today: day }, { steps: 2000 }), k = "k".repeat(32);
  try {
    const old = await PGlite.create(dir); await old.exec(fs.readFileSync(new URL("./fixtures/before-encryption.sql", import.meta.url), "utf8"));
    const q = (s: string, v: unknown[]) => old.query(s, v as any[]);
    await q("insert into households (id, name, key_hash, settings, pantry) values ($1, 'Old home', $2, $3, $4)", [h, crypto.createHash("sha256").update(k).digest("hex"), settings, { rice: 700 }]);
    await q("insert into people (id, household_id, name, profile, consent) values ($1, $2, $3, $4, $5)", [p, h, profile.name, profile, { grantedBy: "Me", isGuardian: false, date: day }]);
    await q("insert into labs (person_id, test, value, date) values ($1, 'hba1c', 5.4, $2)", [p, day]); await q("insert into logs (person_id, date, kind, approx_kcal) values ($1, $2, 'off_plan', 500)", [p, day]);
    await q("insert into weigh_ins values ($1, $2, 71.5)", [p, day]); await q("insert into reflections values ($1, $2, 4, null, 'fine')", [p, day]); await q("insert into meals_done values ($1, $2, 'lunch')", [p, day]);
    await q("insert into eating_out (household_id, date, kind, cost, place) values ($1, $2, 'out', 30000, 'Corner')", [h, day]); await q("insert into plans (id, household_id, starts_on, input, plan) values ($1, $2, $3, $4, $5)", [plan, h, day, { ...house, today: day }, built]);
    await q("insert into purchases values ($1, 1, $2, $3, 999)", [plan, built.purchases[0].lines[0].food, day]);
    const pair = { publicKey: "public-one", privateKey: "private-one" }; await old.exec("create table app_keys (name text primary key, value jsonb not null)"); await q("insert into app_keys values ('vapid', $1)", [pair]); await old.close();

    for (let i = 0; i < 2; i++) { // the second time there is nothing to upgrade
      const db = await openDb({ folder: dir }), s = createService(db, { today: () => "2026-12-22", steps: 2000 });
      try {
        assert.equal((await s.authenticate(k)).id, h); const x = await s.exportData(h);
        assert.deepEqual([x.settings.name, x.household.monthlyBudget, x.household.people[0].labs, x.household.people[0].logs, x.weighIns[0].kg, x.reflections[0].note, x.eatingOut[0].place, x.purchases[0].actualPrice, x.mealsDone.length], ["Old home", house.monthlyBudget, [{ test: "hba1c", value: 5.4, date: day, confirmed: true }], [{ kind: "off_plan", date: day, approxKcal: 500 }], 71.5, "fine", "Corner", 999, 1]);
        assert.deepEqual((await s.plan(h)).plan, JSON.parse(JSON.stringify(built))); assert.deepEqual((await s.household(h)).atHome, { rice: 700 });
        await s.saveLabs(h, p, [{ test: "hba1c", value: 5.6, date: day, confirmed: true }]); await s.saveLabs(h, p, [{ test: "hba1c", value: 5.4, date: day, confirmed: true }]);
        const text = JSON.stringify([await db.q("select * from households"), await db.q("select * from people"), await db.q("select * from labs"), await db.q("select * from logs"), await db.q("select * from plans")]);
        assert.equal((await createReminders(s).publicKey()).publicKey, pair.publicKey, "phones keep getting notifications"); assert.ok(!JSON.stringify(await db.q("select * from app_keys")).includes("private-one"));
        for (const w of ["Old home", profile.name, "hba1c", "off_plan"]) assert.ok(!text.includes(w), w);
      } finally { await db.close(); }
    }
    assert.equal(fs.statSync(path.join(folder, "data-key")).mode & 0o777, 0o600);
    await assert.rejects(openDb({ folder: dir, key }), /data key is not the one/);
  } finally { fs.rmSync(folder, { recursive: true }); }
});

test("a backup opens with the data key only, and gives back the same data", async () => {
  const db = await openDb({ key }), s = createService(db, { steps: 2000 }), { people, ...settings } = openHousehold("single"), { labs: _, logs: __, weighIns: ___, eatenKcal: ____, ...profile } = people[0];
  const { id, key: k } = await s.createHousehold({ name: "Home", settings }), p = await s.createPerson(id, { profile, consent: { grantedBy: "Me", isGuardian: false } }); await s.reflect(id, p.id, { mood: 5, note: "good" }); await s.createPlan(id);
  await db.q("insert into activity (actor, action) values ('admin', 'x'), ('admin', 'y')");
  const all = new Set((await db.q("select table_name as t from information_schema.tables where table_schema = current_schema()")).map((x) => x.t)); assert.deepEqual([...TABLES, ...LEFT_OUT].sort(), [...all].sort(), "every table is either copied or left out on purpose");
  const { file } = await makeBackup(db.q, createVault(key).backupKeys().publicKey);
  assert.ok(!file.includes(id)); assert.throws(() => openBackup(file, createVault(crypto.randomBytes(32))), /does not open/); const bad = Buffer.from(file); bad[bad.length - 5] ^= 1; assert.throws(() => openBackup(bad, db.vault), /does not open/);
  const before = await s.exportData(id), copy = openBackup(file, db.vault), other = await openDb({ key }); await restore(other, copy);
  const t = createService(other); assert.equal((await t.authenticate(k)).id, id); assert.deepEqual(await t.exportData(id), before);
  await other.q("insert into activity (actor, action) values ('admin', 'z')"); assert.equal((await other.q("select max(id)::int as n from activity"))[0].n, 3);
  await assert.rejects(restore(other, copy), /already has households/); await db.close(); await other.close();
});

/** Saves made-up households with a made-up past, for the demo and for the online trial. */
import { addDays } from "../engine/progress.ts";
import type { Household } from "../engine/plan.ts";
import { MEALS } from "../engine/types.ts";
import { openHousehold } from "../tools/households.ts";
import { createAdmin } from "./admin.ts";
import type { Db } from "./db.ts";
import { createService } from "./service.ts";

const now = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());

type Extra = Pick<Partial<Household>, "monthlyBudget" | "familyMeals">;
/** The example family also eats out and orders in. */
export const FAMILY_MEALS: Extra = { monthlyBudget: 680000, familyMeals: [{ kind: "out", day: "sunday", meal: "lunch", times: 2, cost: 45000 }, { kind: "delivery", day: "friday", meal: "dinner", times: 2, cost: 28000 }] };

export function exampleFiller(db: Db) {
  let pretend = ""; // while filling it in, the past
  const s = createService(db, { today: () => pretend || now() }), admin = createAdmin(db, s);
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  async function fill(example: string, name: string, lang: "en" | "es", daysBack: number, following: number, extra: Extra = {}) {
    const { people, today: _, pantry: __, ownPrices: ___, ...settings } = openHousehold(example), start = addDays(now(), -daysBack);
    pretend = start;
    const { id: h, key } = await s.createHousehold({ name, lang, settings: { ...settings, ...extra } }), ids: string[] = [];
    await admin.record("admin", "create_household", h, null);
    for (const { labs, logs, weighIns: _w, eatenKcal: _e, ...profile } of people) {
      const { id } = await s.createPerson(h, { profile, consent: { grantedBy: people[0].name, isGuardian: true } }); ids.push(id);
      if (labs?.length) await s.saveLabs(h, id, labs.map((x) => ({ ...x, date: addDays(start, -20) })));
      for (const x of logs ?? []) await s.log(h, id, { ...x, date: start });
    }
    await s.createPlan(h); await admin.record("household", "create_plan", h, null);
    for (let d = 0; d <= daysBack; d++) {
      pretend = addDays(start, d); const isToday = d === daysBack;
      if (d % 7 === 0) for (const l of (await s.purchases(h, d / 7 + 1)).lines) if (!isToday || random() < 0.4) await s.markPurchase(h, d / 7 + 1, l.food, { done: true, ...(random() < 0.5 && { actualPrice: Math.round((l.cost * (0.94 + random() * 0.14)) / 10) * 10 }) });
      for (const [i, id] of ids.entries()) {
        for (const [m, meal] of MEALS.entries()) if (random() < following - i * 0.06 && (!isToday || m === 0)) await s.markMeal(h, id, pretend, meal, { done: true });
        const p = people[i];
        if (p.age >= 18 && d % 4 === 0) await s.weigh(h, id, { kg: Math.round((p.weightKg - (p.targetWeightKg && !p.noDiet ? d * 0.055 : 0) + (random() - 0.5) * 0.5) * 10) / 10 });
        if (i === 0 && !isToday && random() < 0.6) await s.reflect(h, id, { mood: 3 + Math.floor(random() * 3), question: "enjoyed" });
        if (i === 0 && d === 9) await s.log(h, id, { kind: "off_plan", approxKcal: 700 });
      }
    }
    // They really paid for the family meals that already happened.
    for (const m of (await s.budget(h)).plan?.familyMeals ?? []) if (m.date < now()) await s.addEatingOut(h, { date: m.date, kind: m.kind, cost: Math.round((m.cost * (0.9 + random() * 0.25)) / 100) * 100 });
    pretend = "";
    return key;
  }
  return { service: s, fill };
}

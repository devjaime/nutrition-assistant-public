/**
 * Accounts with email and password. There is no email service: links are handed over by whoever manages the family, and each account has a
 * recovery code. Passwords, codes, links and sessions are kept only as hashes; the email is sealed.
 */
import crypto from "node:crypto";
import { z } from "zod";
import { T } from "../engine/i18n.ts";
import type { Db, Query } from "./db.ts";
import type { Viewer } from "./privacy.ts";
import { ApiError, hash, type Service } from "./service.ts";

const email = z.string().trim().toLowerCase().max(200).pipe(z.email()), password = z.string().min(1).max(200), token = z.string().trim().min(20).max(100), newPassword = z.string().min(12).max(200), sharing = z.enum(["private", "household"]);
export const AccountInputs = {
  signIn: z.strictObject({ email, password }),
  link: z.strictObject({ token }),
  join: z.strictObject({ token, email, password: newPassword, consent: z.boolean().optional(), sharing: sharing.optional() }),
  recover: z.strictObject({ email, code: z.string().max(60), password: newPassword }),
  reset: z.strictObject({ token, password: newPassword }),
  changePassword: z.strictObject({ password, newPassword }),
  confirm: z.strictObject({ password }),
  invite: z.strictObject({ person: z.uuid() }),
  me: z.strictObject({ person: z.uuid() }),
  sharing: z.strictObject({ sharing }),
  role: z.strictObject({ role: z.enum(["owner", "member"]) }),
};
const COST = { N: 65536, r: 8, p: 2, maxmem: 128 * 1024 * 1024 }; // scrypt, 64 MB each time
const scrypt = (text: string, salt: Buffer) => new Promise<Buffer>((ok, bad) => crypto.scrypt(text.normalize("NFKC"), salt, 32, COST, (e, k) => (e ? bad(e) : ok(k))));
async function protect(text: string) { const salt = crypto.randomBytes(16); return `scrypt.${salt.toString("base64url")}.${(await scrypt(text, salt)).toString("base64url")}`; }
async function matches(text: string, saved: string) { const [, salt, key] = saved.split("."); return crypto.timingSafeEqual(await scrypt(text, Buffer.from(salt, "base64url")), Buffer.from(key, "base64url")); }
const NOBODY = protect(crypto.randomBytes(16).toString("hex")); // an unknown email takes as long as a wrong password

const LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // without the ones that look alike
const newCode = () => Array.from({ length: 5 }, () => Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join("")).join("-");
const cleanCode = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]/g, "");
const newToken = () => crypto.randomBytes(32).toString("base64url");
const SESSION_DAYS = 30, SESSION_MAX_DAYS = 180, LINK_DAYS = 7;
/** In SQL, whether the session `s` is still good. */
export const LIVE = `s.used_at > now() - interval '${SESSION_DAYS} days' and s.created_at > now() - interval '${SESSION_MAX_DAYS} days'`;
/** Someone's reminders stay only on their own phones once they have an account. */
const onlyOwnPhones = (q: Query, person: string, account: string) => q("delete from push_devices where person_id = $1 and (session_hash is null or session_hash not in (select token_hash from sessions where account_id = $2))", [person, account]);

export function createAccounts(db: Db, s: Service) {
  /** At most `max` attempts in 15 minutes for the same address or email. */
  async function limit(kind: string, who: string, max: number) {
    const bucket = db.vault.tag(`${kind}:${who}`);
    await db.q("delete from attempts where at < now() - interval '1 day'");
    await db.q("insert into attempts (bucket) values ($1)", [bucket]);
    if ((await db.q("select count(*)::int as n from attempts where bucket = $1 and at > now() - interval '15 minutes'", [bucket]))[0].n > max) throw new ApiError(429, T("Too many attempts. Wait 15 minutes and try again.", "Demasiados intentos. Espera 15 minutos y prueba de nuevo."));
  }
  function goodPassword(p: string, mail: string) {
    const x = p.toLowerCase();
    if (new Set(x).size < 5 || (mail.split("@")[0].length > 3 && x.includes(mail.split("@")[0]))) throw new ApiError(400, T("Choose a password that is harder to guess, without your email in it. Four random words work well.", "Elige una clave más difícil de adivinar, sin tu correo. Cuatro palabras al azar sirven."));
  }
  const byEmail = async (q: Query, mail: string) => (await q("select id, household_id, password, recovery_hash from accounts where email_tag = $1", [db.vault.tag(`email:${mail}`)]))[0];
  async function open(q: Query, account: string) { const t = newToken(); await q("delete from sessions where used_at < now() - interval '30 days'"); await q("insert into sessions (token_hash, account_id) values ($1, $2)", [hash(t), account]); return t; }
  const badLink = () => new ApiError(404, T("This link was already used or is no longer valid. Ask for a new one.", "Este enlace ya se usó o venció. Pide uno nuevo."));
  const wrong = () => new ApiError(401, T("The email or the password is not right.", "El correo o la clave no son correctos."));
  const invitation = async (q: Query, token: string) => (await q("select household_id, person_id, account_id from invitations where token_hash = $1 and expires_at > now()", [hash(token)]))[0];
  const newInvitation = async (q: Query, household: string, to: { person?: string; account?: string }) => {
    const t = newToken(); await q("delete from invitations where person_id = $1 or account_id = $2 or expires_at < now()", [to.person ?? null, to.account ?? null]);
    const [x] = await q(`insert into invitations (token_hash, household_id, person_id, account_id, expires_at) values ($1, $2, $3, $4, now() + interval '${LINK_DAYS} days') returning expires_at`, [hash(t), household, to.person ?? null, to.account ?? null]);
    return { token: t, expiresAt: new Date(x.expires_at).toISOString() };
  };
  async function confirmPassword(v: Viewer, text: string) {
    await limit("confirm", v.account, 10);
    const [x] = await db.q("select password from accounts where id = $1", [v.account]);
    if (!x || !(await matches(text, x.password))) throw new ApiError(403, T("That password is not right.", "Esa clave no es correcta."));
  }
  /** Changes the password, closes every session and gives a new recovery code. */
  async function renew(q: Query, account: string, text: string) {
    const code = newCode(); await q("update accounts set password = $2, recovery_hash = $3 where id = $1", [account, await protect(text), hash(cleanCode(code))]);
    await q("delete from sessions where account_id = $1", [account]); await q("delete from invitations where account_id = $1", [account]);
    return { session: await open(q, account), recoveryCode: code };
  }

  const a = {
    limit,
    async authenticate(token: string): Promise<(Viewer & { lang: "en" | "es" }) | null> {
      const [x] = token ? await db.q(`select a.id, a.household_id, a.role, a.person_id, h.lang, s.used_at < now() - interval '1 day' as stale from sessions s join accounts a on a.id = s.account_id join households h on h.id = a.household_id
        where s.token_hash = $1 and ${LIVE}`, [hash(token)]) : [];
      if (!x) return null;
      if (x.stale) await db.q("update sessions set used_at = now() where token_hash = $1", [hash(token)]);
      return { account: x.id, household: x.household_id, role: x.role, person: x.person_id, lang: x.lang };
    },
    async signIn(x: z.infer<typeof AccountInputs.signIn>) {
      await limit("sign-in", x.email, 10);
      const f = await byEmail(db.q, x.email), good = await matches(x.password, f?.password ?? (await NOBODY));
      if (!f || !good) throw wrong();
      return { session: await open(db.q, f.id) };
    },
    signOut: (token: string) => db.q("delete from sessions where token_hash = $1", [hash(token)]),
    /** What a link is for, before using it. A household's key works as the link for its first account. */
    async link({ token }: z.infer<typeof AccountInputs.link>) {
      const i = await invitation(db.q, token);
      if (i?.account_id) return { kind: "reset" as const };
      const [h] = i ? [{ id: i.household_id }] : await db.q("select id from households where key_hash = $1", [hash(token)]);
      if (!h) throw badLink();
      const { name } = await s.houseOf(db.q, h.id);
      return i ? { kind: "person" as const, household: name, person: (await s.personOf(db.q, h.id, i.person_id)).name } : { kind: "household" as const, household: name };
    },
    async join(x: z.infer<typeof AccountInputs.join>) {
      goodPassword(x.password, x.email);
      const id = crypto.randomUUID(), code = newCode(), saved = await protect(x.password);
      return db.tx(async (q) => {
        const [i] = await q("delete from invitations where token_hash = $1 and expires_at > now() and person_id is not null returning household_id, person_id", [hash(x.token)]);
        // The key opens one account and stops working.
        const [h] = i ? [{ id: i.household_id }] : await q("update households set key_hash = $2 where key_hash = $1 returning id", [hash(x.token), hash(newToken())]);
        if (!h) throw badLink();
        if (await byEmail(q, x.email)) throw new ApiError(409, T("There is already an account with that email. Use another one.", "Ya hay una cuenta con ese correo. Usa otro."));
        if (i) {
          if (!x.consent) throw new ApiError(400, T("To keep your health data we need your permission.", "Para guardar tus datos de salud necesitamos tu permiso."));
          const p = await s.personOf(q, h.id, i.person_id); // from here on, the permission is their own
          await q("update people set data = $2, sharing = $3 where id = $1", [p.id, p.box.seal({ profile: p.profile, consent: { grantedBy: p.name, isGuardian: false, own: true, date: s.today() } }, `people:${p.id}`), x.sharing ?? "private"]);
        }
        await q("insert into accounts (id, household_id, person_id, role, email_tag, email, password, recovery_hash) values ($1, $2, $3, $4, $5, $6, $7, $8)", [id, h.id, i?.person_id ?? null, i ? "member" : "owner", db.vault.tag(`email:${x.email}`), db.vault.seal(x.email, `accounts:${id}`), saved, hash(cleanCode(code))]);
        if (i) await onlyOwnPhones(q, i.person_id, id);
        return { session: await open(q, id), recoveryCode: code, household: h.id as string };
      });
    },
    async recover(x: z.infer<typeof AccountInputs.recover>) {
      await limit("recover", x.email, 10); goodPassword(x.password, x.email);
      const f = await byEmail(db.q, x.email);
      if (!f || !crypto.timingSafeEqual(Buffer.from(f.recovery_hash), Buffer.from(hash(cleanCode(x.code))))) throw new ApiError(401, T("The email or the recovery code is not right.", "El correo o el código de recuperación no son correctos."));
      return db.tx((q) => renew(q, f.id, x.password));
    },
    reset: (x: z.infer<typeof AccountInputs.reset>) => db.tx(async (q) => {
      const [i] = await q("delete from invitations where token_hash = $1 and expires_at > now() and account_id is not null returning account_id, household_id", [hash(x.token)]);
      if (!i) throw badLink();
      const [f] = await q("select email from accounts where id = $1", [i.account_id]); goodPassword(x.password, db.vault.open(f.email, `accounts:${i.account_id}`));
      return renew(q, i.account_id, x.password);
    }),

    /** The account that is open. */
    async me(v: Viewer) {
      const [x] = await db.q("select a.email, a.created_at::text as created, p.sharing from accounts a left join people p on p.id = a.person_id where a.id = $1", [v.account]);
      return { id: v.account, role: v.role, person: v.person, sharing: (x.sharing ?? null) as "private" | "household" | null, email: db.vault.open(x.email, `accounts:${v.account}`) as string, createdAt: x.created as string };
    },
    /** Who can enter, and who has a link waiting. Never their emails. */
    async list(household: string) {
      const accounts = await db.q("select id, person_id as person, role, created_at::text as since from accounts where household_id = $1 order by created_at", [household]);
      const invited = await db.q("select person_id as person, expires_at from invitations where household_id = $1 and person_id is not null and expires_at > now()", [household]);
      return { accounts: accounts as { id: string; person: string | null; role: Viewer["role"]; since: string }[], invited: invited.map((x) => ({ person: x.person as string, expiresAt: new Date(x.expires_at).toISOString() })) };
    },
    async changePassword(v: Viewer, x: z.infer<typeof AccountInputs.changePassword>) {
      await confirmPassword(v, x.password); goodPassword(x.newPassword, (await a.me(v)).email);
      return db.tx((q) => renew(q, v.account, x.newPassword));
    },
    async newCode(v: Viewer, x: z.infer<typeof AccountInputs.confirm>) {
      await confirmPassword(v, x.password); const code = newCode();
      await db.q("update accounts set recovery_hash = $2 where id = $1", [v.account, hash(cleanCode(code))]);
      return { recoveryCode: code };
    },
    invite: (v: Viewer, x: z.infer<typeof AccountInputs.invite>) => db.tx(async (q) => {
      const p = await s.personOf(q, v.household, x.person);
      if (p.profile.age < 16) throw new ApiError(400, T("Under 16, their mother, father or guardian keeps their data. They do not have an account of their own.", "Los menores de 16 no tienen cuenta propia: sus datos los lleva su madre, padre o tutor."));
      if ((await q("select 1 from accounts where person_id = $1", [x.person])).length) throw new ApiError(409, T(`${p.name} already has an account.`, `${p.name} ya tiene una cuenta.`));
      return newInvitation(q, v.household, { person: x.person });
    }),
    async cancelInvitation(v: Viewer, person: string) { await db.q("delete from invitations where household_id = $1 and person_id::text = $2", [v.household, person]); return { ok: true }; },
    /** The first account says who it is. Once. */
    iAm: (v: Viewer, x: z.infer<typeof AccountInputs.me>) => db.tx(async (q) => {
      await s.houseOf(q, v.household, true); const p = await s.personOf(q, v.household, x.person);
      if (v.person) throw new ApiError(409, T("You already said who you are.", "Ya dijiste quién eres."));
      if (p.profile.age < 16 || (await q("select 1 from accounts where person_id = $1", [x.person])).length) throw new ApiError(409, T("That person cannot be you.", "Esa persona no puedes ser tú."));
      await q("delete from invitations where person_id = $1", [x.person]); await q("update accounts set person_id = $2 where id = $1 and person_id is null", [v.account, x.person]); await onlyOwnPhones(q, x.person, v.account);
      return { ok: true };
    }),
    async share(v: Viewer, x: z.infer<typeof AccountInputs.sharing>) {
      if (!v.person) throw new ApiError(409, T("First say who you are in the family.", "Primero di quién eres en la familia."));
      await db.q("update people set sharing = $2 where id = $1", [v.person, x.sharing]); return { ok: true };
    },
    setRole: (v: Viewer, id: string, x: z.infer<typeof AccountInputs.role>) => db.tx(async (q) => {
      await s.houseOf(q, v.household, true);
      const all = await q("select id, role from accounts where household_id = $1", [v.household]);
      if (!all.some((y) => y.id === id)) throw new ApiError(404, T("That account does not exist.", "Esa cuenta no existe."));
      if (x.role === "member" && !all.some((y) => y.id !== id && y.role === "owner")) throw new ApiError(409, T("The family needs someone who manages it.", "La familia necesita a alguien que la administre."));
      await q("update accounts set role = $2 where id = $1", [id, x.role]);
      if (x.role === "member") await q("delete from push_devices d using sessions s, accounts a where s.token_hash = d.session_hash and a.id = s.account_id and a.id = $1 and d.person_id is distinct from a.person_id", [id]); return { ok: true };
    }),
    /** Deletes the account, the person and everything about them. */
    async remove(v: Viewer, x: z.infer<typeof AccountInputs.confirm>) {
      await confirmPassword(v, x.password);
      return db.tx(async (q) => {
        await s.houseOf(q, v.household, true);
        const others = await q("select role from accounts where household_id = $1 and id <> $2", [v.household, v.account]);
        if (!others.length) throw new ApiError(409, T("Yours is the only account. To delete everything, delete the family.", "La tuya es la única cuenta. Para borrar todo, borra la familia."));
        if (!others.some((y) => y.role === "owner")) throw new ApiError(409, T("First choose who else will manage the family.", "Primero elige quién más va a administrar la familia."));
        if (v.person) await s.removePerson(q, v.household, v.person);
        await q("delete from accounts where id = $1", [v.account]); return { ok: true };
      });
    },
    async removeHousehold(v: Viewer, x: z.infer<typeof AccountInputs.confirm>) {
      if (v.role !== "owner") throw new ApiError(403, T("Only who manages the family can do this.", "Solo quien administra la familia puede hacer esto."));
      await confirmPassword(v, x.password); return s.deleteHousehold(v.household);
    },
    /** For who lost both the password and the code. Only the administration makes this link. */
    async resetLink(household: string, account: string) {
      const [x] = await db.q("select id from accounts where id::text = $1 and household_id = $2", [account, household]);
      if (!x) throw new ApiError(404, T("That account does not exist.", "Esa cuenta no existe."));
      return newInvitation(db.q, household, { account: x.id });
    },
  };
  return a;
}
export type Accounts = ReturnType<typeof createAccounts>;
export const SESSION_SECONDS = SESSION_DAYS * 86400;

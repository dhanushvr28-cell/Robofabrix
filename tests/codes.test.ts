// Emailed codes: signing up, changing a password and getting back in, for all three roles. Needs the local stand-in for Gmail.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "../scripts/_db.ts";
import { hashPassword } from "../src/worker/crypto.ts";

const BASE = "http://localhost:8787", PW = "correct horse battery", TAG = `code${Date.now()}`, mail = (n: string) => `${TAG}-${n}@example.com`, hasInbox = await fetch(`${BASE}/__inbox`).then((r) => r.json(), () => null).then(Array.isArray, () => false);
class Client {
  cookie = "";
  async post(path: string, data: unknown = {}, method = "POST") { const r = await fetch(`${BASE}/api${path}`, { method, headers: { origin: BASE, "content-type": "application/json", ...(this.cookie ? { cookie: this.cookie } : {}) }, body: method === "GET" ? undefined : JSON.stringify(data) }); const set = r.headers.get("set-cookie"); if (set) this.cookie = set.split(";")[0]!; const text = await r.text(); return { status: r.status, text, json: JSON.parse(text) }; }
  login = (n: string, password = PW) => this.post("/auth/login", { email: mail(n), password });
}
const all = async (n: string) => ((await (await fetch(`${BASE}/__inbox`)).json()) as { to: string; raw: string }[]).filter((m) => m.to === mail(n));
const code = async (n: string) => { for (let i = 0; i < 40; i++) { const m = (await all(n)).filter((x) => /is your code/.test(x.raw)); if (m.length) return /Subject: (\d{6})/.exec(m.at(-1)!.raw)![1]!; await new Promise((r) => setTimeout(r, 50)); } throw new Error("no code arrived"); };
const wrong = (c: string) => String((Number(c) + 1) % 1_000_000).padStart(6, "0"), admin = new Client();

describe.runIf(hasInbox)("emailed codes", () => {
  beforeAll(async () => {
    const hash = await hashPassword(PW); await sql`delete from secrets`; await sql`delete from rate_limits`;
    for (const [n, role] of [["admin", "admin"], ["tech", "technician"], ["shopper", "customer"], ["off", "customer"]] as const) await sql`insert into users (email, name, role, password_hash, active) values (${mail(n)}, ${n}, ${role}, ${hash}, ${n !== "off"})`;
    await admin.login("admin");
  });
  beforeEach(() => sql`delete from rate_limits`);
  afterAll(async () => { await sql`delete from secrets`; await sql`delete from users where email like ${`${TAG}%`}`; await sql`delete from email_codes where email like ${`${TAG}%`}`; await sql`delete from rate_limits`; await sql.end(); });

  it("saves a Gmail account only after Gmail accepts it, and never shows the password again", async () => {
    const save = (d: object) => admin.post("/admin/integrations", d, "PATCH");
    expect((await new Client().post("/auth/forgot", { email: mail("shopper") })).status).toBe(503); // off until then
    expect((await save({ gmail_address: "shop@gmail.com", gmail_app_password: "my normal password 1" })).status).toBe(400);
    const no = await save({ gmail_address: "shop@gmail.com", gmail_app_password: "zzzz zzzz zzzz zzzz" }); expect(no.status).toBe(400); expect(no.json.error).toContain("didn't accept"); expect((await sql`select 1 from secrets`).length).toBe(0);
    expect((await save({ gmail_address: "shop@gmail.com", gmail_app_password: "abcd efgh ijkl mnop" })).status).toBe(200);
    expect((await admin.post("/admin/integrations", {}, "GET")).text).not.toContain("abcdefghijklmnop"); expect((await sql`select value from secrets where name = 'gmail_app_password'`)[0]!.value).not.toContain("abcdefgh");
    expect((await admin.post("/admin/integrations/test", { what: "mail" })).status).toBe(200); expect((await all("admin")).at(-1)!.raw).toContain("Test email");
  });
  it("makes an account only once the code is right", async () => {
    const c = new Client(), d = { name: "New <b>Person</b>", email: mail("new"), phone: "", password: PW };
    const r = await c.post("/auth/signup", d); expect(r.json.verify).toBe(true); expect((await sql`select 1 from users where email = ${mail("new")}`).length).toBe(0);
    const k = await code("new"); expect((await c.post("/auth/signup", { ...d, code: wrong(k) })).status).toBe(400); expect((await c.post("/auth/signup", { ...d, email: mail("thief"), code: k })).status).toBe(400);
    expect((await c.post("/auth/signup", { ...d, code: k })).status).toBe(201); expect((await c.post("/auth/me", {}, "GET")).json.user).toMatchObject({ role: "customer", email_verified: true });
  });
  it("changes a password for every role only with the code, and the old one works until then", async () => {
    for (const n of ["admin", "tech", "shopper"]) {
      const c = new Client(), next = `brand new ${n} 1`; await c.login(n);
      expect((await c.post("/auth/password", { current: "not my password", password: next })).status).toBe(400); expect((await all(n)).filter((m) => /confirm your new/i.test(m.raw)).length).toBe(0);
      expect((await c.post("/auth/password", { current: PW, password: next })).json.verify).toBe(true);
      expect((await new Client().login(n)).status, "old password still works").toBe(200); expect((await new Client().login(n, next)).status).toBe(401);
      const k = await code(n); expect((await c.post("/auth/password", { current: PW, password: next, code: wrong(k) })).status).toBe(400);
      expect((await c.post("/auth/password", { current: PW, password: next, code: k })).status).toBe(200); expect((await new Client().login(n)).status).toBe(401); expect((await new Client().login(n, next)).status).toBe(200);
      await new Promise((r) => setTimeout(r, 300)); expect((await all(n)).at(-1)!.raw).toContain("Your password was changed");
    }
  });
  it("lets every role back in with a code, once", async () => {
    for (const n of ["admin", "tech", "shopper"]) {
      const c = new Client(), old = await all(n); expect((await c.post("/auth/forgot", { email: mail(n) })).status).toBe(200);
      while ((await all(n)).length === old.length) await new Promise((r) => setTimeout(r, 40));
      const k = await code(n), d = { email: mail(n), code: k, password: `found again ${n}` };
      expect((await c.post("/auth/reset", { ...d, code: wrong(k) })).status).toBe(400); expect((await c.post("/auth/reset", d)).status).toBe(200); expect((await c.post("/auth/reset", { ...d, password: "a second try 22" })).status).toBe(400);
      expect((await new Client().login(n, `found again ${n}`)).status).toBe(200);
    }
  });
  it("says the same thing for an unknown or turned-off account, and sends nothing", async () => {
    const a = await new Client().post("/auth/forgot", { email: mail("nobody") }), b = await new Client().post("/auth/forgot", { email: mail("off") }), c = await new Client().post("/auth/forgot", { email: mail("shopper") });
    expect([a.status, a.text]).toEqual([c.status, c.text]); expect(b.text).toBe(c.text); await new Promise((r) => setTimeout(r, 300)); expect((await all("nobody")).length + (await all("off")).length).toBe(0);
  });
  it("cancels a code after five wrong tries, after ten minutes, and limits how many are sent", async () => {
    await sql`delete from email_codes`; const c = new Client(), before = (await all("shopper")).length; await c.post("/auth/forgot", { email: mail("shopper") }); while ((await all("shopper")).length === before) await new Promise((r) => setTimeout(r, 40));
    const k = await code("shopper"), d = { email: mail("shopper"), password: "should not work 1" };
    for (let i = 0; i < 5; i++) expect((await c.post("/auth/reset", { ...d, code: wrong(k) })).status).toBe(400);
    expect((await c.post("/auth/reset", { ...d, code: k })).status).toBe(400);
    await sql`update email_codes set attempts = 0, expires_at = now() - interval '1 second'`; expect((await c.post("/auth/reset", { ...d, code: k })).status).toBe(400);
    await sql`delete from rate_limits`; const s = []; for (let i = 0; i < 7; i++) s.push((await c.post("/auth/forgot", { email: mail("shopper") })).status); expect(s).toContain(429);
  });
  it("can't use a code meant for something else, and keeps codes out of the database and replies", async () => {
    const c = new Client(); await c.login("tech", "found again tech"); const before = (await all("tech")).length; const r = await c.post("/auth/password", { current: "found again tech", password: "yet another one 1" }); while ((await all("tech")).length === before) await new Promise((x) => setTimeout(x, 40));
    const k = await code("tech"); expect(r.text).not.toContain(k); expect((await c.post("/auth/reset", { email: mail("tech"), code: k, password: "yet another one 1" })).status).toBe(400);
    expect(JSON.stringify(await sql`select * from email_codes`)).not.toContain(k);
  });
});

import { deleteCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { audit, body, f, fail, ip, limit, route, type Ctx, type SessionUser } from "../core.ts";
import { masked, sendCode, useCode } from "../codes.ts";
import { mail } from "../mail.ts";
import { filled } from "../vault.ts";
import { hashPassword, newToken, sha256, verifyPassword } from "../crypto.ts";

const DAY = 86400;
const CODE = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from the email");
const isHttps = (c: Ctx) => new URL(c.req.url).protocol === "https:";
export const cookieName = (c: Ctx) => (isHttps(c) ? "__Host-rf_session" : "rf_session");

/** Staff sessions end after 12 hours, or 2 hours idle. Customer sessions last 30 days. */
export async function loadSession(c: Ctx, token: string) {
  const sql = c.get("sql"), hash = sha256(token);
  const [u] = await sql`
    select u.id, u.email, u.name, u.phone, u.role, u.permissions, u.must_change_password, u.email_verified, u.address, u.city, u.state, u.pincode,
           s.last_seen_at < now() - interval '5 minutes' as stale
    from sessions s join users u on u.id = s.user_id
    where s.token_hash = ${hash} and s.expires_at > now() and u.active
      and (u.role = 'customer' or s.last_seen_at > now() - interval '2 hours')`;
  if (!u) return;
  if (u.stale) await sql`update sessions set last_seen_at = now() where token_hash = ${hash}`;
  const { stale: _, ...user } = u;
  c.set("user", user as SessionUser);
  c.set("sessionHash", hash);
}

async function startSession(c: Ctx, userId: number, role: string) {
  const sql = c.get("sql"), token = newToken(), seconds = role === "customer" ? 30 * DAY : DAY / 2;
  const old = c.get("sessionHash");
  if (old) await sql`delete from sessions where token_hash = ${old}`;
  await sql`insert into sessions (token_hash, user_id, expires_at) values (${sha256(token)}, ${userId}, now() + make_interval(secs => ${seconds}))`;
  setCookie(c, cookieName(c), token, { httpOnly: true, secure: isHttps(c), sameSite: "Lax", path: "/", maxAge: seconds });
}

route("get", "/auth/me", "public", async (c) => c.json({ user: c.get("user") }));

route("post", "/auth/signup", "public", async (c) => {
  const b = await body(c, z.strictObject({ name: f.req(120), email: f.email, phone: f.optPhone.default(""), password: f.password, code: CODE.optional() }));
  const sql = c.get("sql");
  await limit(sql, `signup:${ip(c)}`, 20, 3600);
  const [taken] = await sql`select 1 from users where lower(email) = ${b.email}`;
  if (taken) fail(409, "An account with this email already exists. Sign in instead.");
  // Nothing is saved until the person shows that the address is theirs.
  const checked = (await filled(c)).mail;
  if (checked && !b.code) { await sendCode(c, b.email, "signup"); return c.json({ verify: true, to: masked(b.email) }); }
  if (checked) await useCode(c, b.email, "signup", b.code!);
  // role is fixed here: nothing in the request can change it
  const [u] = await sql`insert into users (email, name, phone, role, password_hash, email_verified) values (${b.email}, ${b.name}, ${b.phone || null}, 'customer', ${await hashPassword(b.password)}, ${checked}) returning id`;
  mail(c, b.email, "Welcome to Robofabrix", `Hello ${b.name},\n\nYour account is ready. You can track orders, pay and get help here:\n${c.env.APP_URL}/account`);
  await startSession(c, u!.id, "customer");
  return c.json({ ok: true }, 201);
});

route("post", "/auth/login", "public", async (c) => {
  const b = await body(c, z.strictObject({ email: f.email, password: z.string().min(1).max(200) }));
  const sql = c.get("sql");
  await limit(sql, `login:${ip(c)}`, 40, 900);
  await limit(sql, `login:${ip(c)}:${b.email}`, 8, 900);
  const [u] = await sql`select id, role, password_hash, active from users where lower(email) = ${b.email}`;
  if (!(await verifyPassword(b.password, u?.password_hash)) || !u!.active) fail(401, "That email and password don't match.");
  await sql`delete from rate_limits where key = ${`login:${ip(c)}:${b.email}`}`;
  await startSession(c, u!.id, u!.role);
  return c.json({ ok: true });
});

route("post", "/auth/logout", "public", async (c) => {
  const hash = c.get("sessionHash");
  if (hash) await c.get("sql")`delete from sessions where token_hash = ${hash}`;
  deleteCookie(c, cookieName(c), { path: "/", secure: isHttps(c) });
  return c.json({ ok: true });
});

const changed = (c: Ctx, email: string) => mail(c, email, "Your password was changed", `The password of your Robofabrix account was just changed, and your other devices were signed out.\n\nIf this wasn't you, choose a new password now:\n${c.env.APP_URL}/forgot`);

// Every role changes a password the same way. The old one keeps working until the emailed code is entered.
route("post", "/auth/password", "user", async (c) => {
  const b = await body(c, z.strictObject({ current: z.string().min(1).max(200), password: f.password, code: CODE.optional() }));
  const sql = c.get("sql"), me = c.get("user")!;
  await limit(sql, `password:${me.id}`, 15, 900);
  const [u] = await sql`select password_hash from users where id = ${me.id}`;
  if (!(await verifyPassword(b.current, u!.password_hash))) fail(400, "Your current password isn't right.");
  if (b.current === b.password) fail(400, "Choose a password you haven't used here.");
  const email = me.email.toLowerCase(), checked = (await filled(c)).mail;
  if (checked && !b.code) { await sendCode(c, email, "password"); return c.json({ verify: true, to: masked(email) }); }
  if (checked) await useCode(c, email, "password", b.code!);
  await sql`update users set password_hash = ${await hashPassword(b.password)}, must_change_password = false, email_verified = email_verified or ${checked} where id = ${me.id}`;
  await sql`delete from sessions where user_id = ${me.id}`; // signs out every other device
  await startSession(c, me.id, me.role);
  await audit(c, sql, "changed password", "user", me.id);
  changed(c, email);
  return c.json({ ok: true });
});

// Customers, technicians and admins can all get back in with a code. The answer is the same whether or not the account exists.
route("post", "/auth/forgot", "public", async (c) => {
  const b = await body(c, z.strictObject({ email: f.email })), sql = c.get("sql");
  if (!(await filled(c)).mail) fail(503, "Codes by email aren't switched on yet. Contact us and we'll help you sign in.");
  await limit(sql, `forgot:${ip(c)}`, 10, 3600);
  await limit(sql, `forgot:${b.email}`, 5, 3600);
  const [u] = await sql`select id from users where lower(email) = ${b.email} and active`;
  if (u) await sendCode(c, b.email, "forgot", true);
  return c.json({ ok: true });
});

route("post", "/auth/reset", "public", async (c) => {
  const b = await body(c, z.union([z.strictObject({ email: f.email, code: CODE, password: f.password }), z.strictObject({ token: z.string().min(20).max(100), password: f.password })]));
  const sql = c.get("sql");
  await limit(sql, `reset:${ip(c)}`, 20, 3600);
  if ("code" in b) await useCode(c, b.email, "forgot", b.code);
  const hash = await hashPassword(b.password);
  const email = await sql.begin(async (tx) => {
    let id: number | undefined;
    if ("token" in b) id = (await tx`delete from password_resets where token_hash = ${sha256(b.token)} and expires_at > now() returning user_id`)[0]?.user_id;
    else id = (await tx`select id from users where lower(email) = ${b.email} and active`)[0]?.id;
    if (!id) fail(400, "This reset link has expired or was already used. Ask for a new one.");
    const [u] = await tx`update users set password_hash = ${hash}, must_change_password = false, email_verified = email_verified or ${"code" in b} where id = ${id} returning email`;
    await tx`delete from sessions where user_id = ${id}`;
    await tx`delete from password_resets where user_id = ${id}`;
    await tx`insert into audit_log (user_id, action, entity, entity_id) values (${id}, 'reset password', 'user', ${String(id)})`;
    return u!.email as string;
  });
  await sql`delete from rate_limits where key like ${"login:%:" + email.toLowerCase().replace(/[\\%_]/g, "\\$&")}`;
  changed(c, email);
  return c.json({ ok: true });
});

// For accounts made before codes existed.
route("post", "/auth/verify", "user", async (c) => {
  const b = await body(c, z.strictObject({ code: CODE.optional() })), me = c.get("user")!, email = me.email.toLowerCase();
  if (me.email_verified) return c.json({ ok: true });
  if (!(await filled(c)).mail) fail(503, "Codes by email aren't switched on yet.");
  if (!b.code) { await sendCode(c, email, "verify"); return c.json({ verify: true, to: masked(email) }); }
  await useCode(c, email, "verify", b.code);
  await c.get("sql")`update users set email_verified = true where id = ${me.id}`;
  return c.json({ ok: true });
});

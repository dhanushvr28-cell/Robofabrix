import { deleteCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { audit, body, f, fail, ip, limit, route, type Ctx, type SessionUser } from "../core.ts";
import { hashPassword, newToken, sha256, verifyPassword } from "../crypto.ts";

const DAY = 86400;
const isHttps = (c: Ctx) => new URL(c.req.url).protocol === "https:";
export const cookieName = (c: Ctx) => (isHttps(c) ? "__Host-rf_session" : "rf_session");

/** Staff sessions end after 12 hours, or 2 hours idle. Customer sessions last 30 days. */
export async function loadSession(c: Ctx, token: string) {
  const sql = c.get("sql"), hash = sha256(token);
  const [u] = await sql`
    select u.id, u.email, u.name, u.phone, u.role, u.permissions, u.must_change_password, u.address, u.city, u.state, u.pincode,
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
  const b = await body(c, z.strictObject({ name: f.req(120), email: f.email, phone: f.optPhone.default(""), password: f.password }));
  const sql = c.get("sql");
  await limit(sql, `signup:${ip(c)}`, 10, 3600);
  const [taken] = await sql`select 1 from users where lower(email) = ${b.email}`;
  if (taken) fail(409, "An account with this email already exists. Sign in instead.");
  // role is fixed here: nothing in the request can change it
  const [u] = await sql`insert into users (email, name, phone, role, password_hash) values (${b.email}, ${b.name}, ${b.phone || null}, 'customer', ${await hashPassword(b.password)}) returning id`;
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

route("post", "/auth/password", "user", async (c) => {
  const b = await body(c, z.strictObject({ current: z.string().min(1).max(200), password: f.password }));
  const sql = c.get("sql"), me = c.get("user")!;
  await limit(sql, `password:${me.id}`, 8, 900);
  const [u] = await sql`select password_hash from users where id = ${me.id}`;
  if (!(await verifyPassword(b.current, u!.password_hash))) fail(400, "Your current password isn't right.");
  if (b.current === b.password) fail(400, "Choose a password you haven't used here.");
  await sql`update users set password_hash = ${await hashPassword(b.password)}, must_change_password = false where id = ${me.id}`;
  await sql`delete from sessions where user_id = ${me.id}`; // signs out every other device
  await startSession(c, me.id, me.role);
  await audit(c, sql, "changed password", "user", me.id);
  return c.json({ ok: true });
});

route("post", "/auth/forgot", "public", async (c) => {
  const b = await body(c, z.strictObject({ email: f.email }));
  const sql = c.get("sql");
  if (!c.env.RESEND_API_KEY) fail(503, "Password reset by email isn't set up yet. Contact us and we'll help you sign in.");
  await limit(sql, `forgot:${ip(c)}`, 10, 3600);
  await limit(sql, `forgot:${b.email}`, 3, 3600);
  // Staff passwords are reset by an admin, never by email.
  const [u] = await sql`select id from users where lower(email) = ${b.email} and role = 'customer' and active`;
  if (u) {
    const token = newToken();
    await sql`delete from password_resets where user_id = ${u.id}`;
    await sql`insert into password_resets values (${sha256(token)}, ${u.id}, now() + interval '30 minutes')`;
    c.executionCtx.waitUntil(
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${c.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: c.env.MAIL_FROM, to: b.email, subject: "Reset your Robofabrix password",
          text: `Open this link within 30 minutes to choose a new password:\n\n${c.env.APP_URL}/reset#${token}\n\nIf you didn't ask for this, you can ignore this email.`,
        }),
      }).then((r) => { if (!r.ok) console.error("Reset email failed", r.status); }),
    );
  }
  return c.json({ ok: true });
});

route("post", "/auth/reset", "public", async (c) => {
  const b = await body(c, z.strictObject({ token: z.string().min(20).max(100), password: f.password }));
  const sql = c.get("sql");
  await limit(sql, `reset:${ip(c)}`, 10, 3600);
  const hash = await hashPassword(b.password);
  await sql.begin(async (tx) => {
    const [r] = await tx`delete from password_resets where token_hash = ${sha256(b.token)} and expires_at > now() returning user_id`;
    if (!r) fail(400, "This reset link has expired or was already used. Ask for a new one.");
    await tx`update users set password_hash = ${hash} where id = ${r.user_id}`;
    await tx`delete from sessions where user_id = ${r.user_id}`;
  });
  return c.json({ ok: true });
});

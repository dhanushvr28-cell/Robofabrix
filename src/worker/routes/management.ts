import { z } from "zod";
import { COMPANY } from "../../shared/company.ts";
import { MODULES, STATE_NAMES, STATES } from "../../shared/constants.ts";
import { audit, body, f, fail, idParam, query, route } from "../core.ts";
import { mail } from "../mail.ts";
import { hashPassword, randomPassword } from "../crypto.ts";

const permissions = z.array(z.enum(MODULES)).max(MODULES.length).transform((v) => [...new Set(v)]);

// Names only, for "assigned to" pickers.
route("get", "/admin/team", "staff", async (c) => c.json(await c.get("sql")`select id, name, role from users where role <> 'customer' and active order by name`));

route("get", "/admin/staff", "admin", async (c) =>
  c.json(await c.get("sql")`select u.id, u.name, u.email, u.phone, u.role, u.permissions, u.active, u.must_change_password, max(s.last_seen_at) as last_seen from users u left join sessions s on s.user_id = u.id where u.role <> 'customer' group by u.id order by u.role, u.name`));

route("post", "/admin/staff", "admin", async (c) => {
  // Only employees and technicians can be made here. Admin accounts come from the create-admin script.
  const b = await body(c, z.strictObject({ name: f.req(120), email: f.email, phone: f.optPhone.default(""), role: z.enum(["employee", "technician"]).default("employee"), permissions: permissions.default([]) })), sql = c.get("sql");
  const [taken] = await sql`select 1 from users where lower(email) = ${b.email}`;
  if (taken) fail(409, "That email already has an account.");
  const password = randomPassword();
  const [u] = await sql`insert into users (name, email, phone, role, permissions, password_hash, must_change_password) values (${b.name}, ${b.email}, ${b.phone || null}, ${b.role}, ${sql.json(b.role === "technician" ? [] : b.permissions)}, ${await hashPassword(password)}, true) returning id`;
  await audit(c, sql, "added", b.role, u!.id, { name: b.name });
  return c.json({ id: u!.id, password }, 201);
});

route("patch", "/admin/staff/:id", "admin", async (c) => {
  const id = idParam(c), sql = c.get("sql");
  const b = await body(c, z.strictObject({ name: f.req(120), email: f.email, phone: f.optPhone, permissions, active: z.boolean() }).partial());
  if (b.email) { const [taken] = await sql`select 1 from users where lower(email) = ${b.email} and id <> ${id}`; if (taken) fail(409, "That email already has an account."); }
  const [r] = await sql`update users set name = coalesce(${b.name ?? null}, name), email_verified = email_verified and lower(email) = lower(coalesce(${b.email ?? null}, email)), email = coalesce(${b.email ?? null}, email), phone = coalesce(${b.phone ?? null}, phone), active = coalesce(${b.active ?? null}::boolean, active),
    permissions = coalesce(${b.permissions ? sql.json(b.permissions) : null}::jsonb, permissions) where id = ${id} and role in ('employee','technician') returning name`;
  if (!r) fail(404, "That person no longer exists.");
  if (b.active === false) await sql`delete from sessions where user_id = ${id}`;
  await audit(c, sql, b.active === false ? "turned off" : "edited", "team member", id, { name: r.name, permissions: b.permissions?.join(", ") });
  return c.json({ ok: true });
});

route("post", "/admin/staff/:id/reset-password", "admin", async (c) => {
  const id = idParam(c), sql = c.get("sql"), password = randomPassword();
  const [r] = await sql`update users set password_hash = ${await hashPassword(password)}, must_change_password = true where id = ${id} and role <> 'admin' returning name, email`;
  if (!r) fail(404, "That account can't be reset here.");
  await sql`delete from sessions where user_id = ${id}`;
  await audit(c, sql, "reset password", "user", id, { name: r.name });
  mail(c, r.email, "Your password was reset", `An admin reset the password of your Robofabrix account. They'll give you a temporary password, and you choose your own when you sign in.\n\nIf you didn't expect this, contact us.`);
  return c.json({ password });
});

route("get", "/admin/customers", "admin", async (c) => {
  const q = query(c, z.strictObject({ search: f.text(80).default("") })), s = `%${q.search.replace(/[\\%_]/g, "\\$&")}%`;
  return c.json(await c.get("sql")`select u.id, u.name, u.email, u.phone, u.city, u.created_at, (select count(*)::int from bills b where b.user_id = u.id) as orders from users u where u.role = 'customer' and (u.name ilike ${s} or u.email ilike ${s} or coalesce(u.phone,'') ilike ${s}) order by u.id desc limit 200`);
});

// Everything the admin can fill in, bank details included. Shoppers get a shorter list from /config.
route("get", "/admin/settings", "admin", async (c) => { const [s] = await c.get("sql")`select * from settings`; const { id: _, info, ...rest } = s!; return c.json({ ...rest, info: { ...COMPANY, ...info } }); });

const line = f.text(120), on = z.boolean();
const Info = z.strictObject({
  founded: line, objective: f.text(400), announcement: f.text(160), story: f.text(4000), supportHours: line, whatsapp: z.string().trim().regex(/^(\d{10,15})?$/, "Use digits only, starting with the country code, such as 919000000000"),
  dispatchWithin: line, deliveredWithin: line, returnWithin: line, refundWithin: line, repairNote: f.text(600), grievanceName: line, grievanceEmail: z.union([z.literal(""), f.email]), grievancePhone: f.optPhone,
}).partial();
route("patch", "/admin/settings", "admin", async (c) => {
  const b = await body(c, z.strictObject({
    company_name: f.req(120), email: f.email, phone: f.optPhone, address: f.text(400), state: z.enum(STATE_NAMES), gstin: f.gstin, ship_to: z.enum(["all", "state"]), delivery_paise: f.paise, free_delivery_over_paise: f.paise,
    cod_on: on, cod_limit_paise: f.paise, upi_on: on, upi_id: z.string().trim().regex(/^([A-Za-z0-9._-]{2,100}@[A-Za-z][A-Za-z0-9.-]{1,60})?$/, "Enter a UPI ID such as name@bank"), upi_name: line,
    bank_on: on, bank_holder: line, bank_name: line, bank_account: z.string().trim().regex(/^(\d{6,20})?$/, "Enter 6 to 20 digits"), bank_ifsc: z.string().trim().toUpperCase().regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, "Enter an 11-character IFSC"), online_on: on, info: Info,
  }).partial()), sql = c.get("sql");
  if (!Object.keys(b).length) fail(400, "Nothing to change.");
  await sql.begin(async (tx) => {
    const [old] = await tx`select * from settings for update`, { info, ...plain } = b, next = { ...old, ...plain } as Record<string, unknown>;
    if (next.gstin && !String(next.gstin).startsWith(STATES[String(next.state)]!)) fail(400, `That GSTIN isn't from ${String(next.state)}. GSTINs there start with ${STATES[String(next.state)]}.`);
    if (![next.cod_on, next.upi_on, next.bank_on, next.online_on].some(Boolean)) fail(400, "Keep at least one way to pay turned on.");
    const set = { ...plain, ...(info ? { info: tx.json({ ...old!.info, ...info }) } : {}) };
    await tx`update settings set ${tx(set as Record<string, string>)}`;
    // The log says what changed. Account numbers stay out of it.
    const changed = Object.keys(plain).filter((k) => String(old![k]) !== String((plain as Record<string, unknown>)[k]));
    await audit(c, tx, "edited", "settings", "", { changed: [...changed, ...(info ? Object.keys(info).filter((k) => old!.info[k] !== (info as Record<string, unknown>)[k]) : [])].join(", ").replaceAll("_", " ") || "nothing" });
  });
  return c.json({ ok: true });
});

route("get", "/admin/audit", "admin", async (c) => {
  const q = query(c, z.strictObject({ person: z.string().regex(/^\d{0,12}$/).default(""), role: z.enum(["", "admin", "technician", "employee"]).default(""), ...f.range, page: f.page })), sql = c.get("sql"), size = 50;
  const where = sql`true ${q.person ? sql`and a.user_id = ${Number(q.person)}` : sql``} ${q.role ? sql`and u.role = ${q.role}` : sql``} ${q.from ? sql`and (a.created_at at time zone 'Asia/Kolkata')::date >= ${q.from}::date` : sql``} ${q.to ? sql`and (a.created_at at time zone 'Asia/Kolkata')::date <= ${q.to}::date` : sql``}`;
  const [t] = await sql`select count(*)::int as n from audit_log a left join users u on u.id = a.user_id where ${where}`;
  const items = await sql`select a.id, a.action, a.entity, a.entity_id, a.detail, a.created_at, coalesce(u.name, 'System') as by, coalesce(u.role, '') as role from audit_log a left join users u on u.id = a.user_id where ${where} order by a.id desc limit ${size} offset ${(q.page - 1) * size}`;
  return c.json({ items, page: q.page, pages: Math.max(1, Math.ceil(t!.n / size)) });
});

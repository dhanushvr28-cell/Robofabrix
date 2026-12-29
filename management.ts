import { z } from "zod";
import { MODULES } from "../../shared/constants.ts";
import { audit, body, f, fail, idParam, query, route } from "../core.ts";
import { hashPassword, randomPassword } from "../crypto.ts";

const permissions = z.array(z.enum(MODULES)).max(MODULES.length).transform((v) => [...new Set(v)]);

// Names only, for "assigned to" pickers.
route("get", "/admin/team", "staff", async (c) => c.json(await c.get("sql")`select id, name, role from users where role <> 'customer' and active order by name`));

route("get", "/admin/staff", "admin", async (c) =>
  c.json(await c.get("sql")`select u.id, u.name, u.email, u.phone, u.role, u.permissions, u.active, u.must_change_password, max(s.last_seen_at) as last_seen from users u left join sessions s on s.user_id = u.id where u.role <> 'customer' group by u.id order by u.role, u.name`));

route("post", "/admin/staff", "admin", async (c) => {
  // Only employees can be made here. Admin accounts come from the create-admin script.
  const b = await body(c, z.strictObject({ name: f.req(120), email: f.email, phone: f.optPhone.default(""), permissions })), sql = c.get("sql");
  const [taken] = await sql`select 1 from users where lower(email) = ${b.email}`;
  if (taken) fail(409, "That email already has an account.");
  const password = randomPassword();
  const [u] = await sql`insert into users (name, email, phone, role, permissions, password_hash, must_change_password) values (${b.name}, ${b.email}, ${b.phone || null}, 'employee', ${sql.json(b.permissions)}, ${await hashPassword(password)}, true) returning id`;
  await audit(c, sql, "added", "employee", u!.id, { name: b.name });
  return c.json({ id: u!.id, password }, 201);
});

route("patch", "/admin/staff/:id", "admin", async (c) => {
  const id = idParam(c), sql = c.get("sql");
  const b = await body(c, z.strictObject({ name: f.req(120), phone: f.optPhone, permissions, active: z.boolean() }).partial());
  const [r] = await sql`update users set name = coalesce(${b.name ?? null}, name), phone = coalesce(${b.phone ?? null}, phone), active = coalesce(${b.active ?? null}::boolean, active),
    permissions = coalesce(${b.permissions ? sql.json(b.permissions) : null}::jsonb, permissions) where id = ${id} and role = 'employee' returning name`;
  if (!r) fail(404, "That employee no longer exists.");
  if (b.active === false) await sql`delete from sessions where user_id = ${id}`;
  await audit(c, sql, b.active === false ? "turned off" : "edited", "employee", id, { name: r.name, permissions: b.permissions?.join(", ") });
  return c.json({ ok: true });
});

route("post", "/admin/staff/:id/reset-password", "admin", async (c) => {
  const id = idParam(c), sql = c.get("sql"), password = randomPassword();
  const [r] = await sql`update users set password_hash = ${await hashPassword(password)}, must_change_password = true where id = ${id} and role <> 'admin' returning name`;
  if (!r) fail(404, "That account can't be reset here.");
  await sql`delete from sessions where user_id = ${id}`;
  await audit(c, sql, "reset password", "user", id, { name: r.name });
  return c.json({ password });
});

route("get", "/admin/customers", "admin", async (c) => {
  const q = query(c, z.strictObject({ search: f.text(80).default("") })), s = `%${q.search.replace(/[\\%_]/g, "\\$&")}%`;
  return c.json(await c.get("sql")`select u.id, u.name, u.email, u.phone, u.city, u.created_at, (select count(*)::int from bills b where b.user_id = u.id) as orders from users u where u.role = 'customer' and (u.name ilike ${s} or u.email ilike ${s} or coalesce(u.phone,'') ilike ${s}) order by u.id desc limit 200`);
});

route("patch", "/admin/settings", "admin", async (c) => {
  const b = await body(c, z.strictObject({ company_name: f.req(120), email: f.email, phone: f.optPhone, address: f.text(400), gstin: f.gstin, delivery_paise: f.paise, free_delivery_over_paise: f.paise })), sql = c.get("sql");
  await sql`update settings set ${sql(b)}`;
  await audit(c, sql, "edited", "settings", "");
  return c.json({ ok: true });
});

route("get", "/admin/audit", "admin", async (c) =>
  c.json(await c.get("sql")`select a.id, a.action, a.entity, a.entity_id, a.detail, a.created_at, coalesce(u.name, 'System') as by from audit_log a left join users u on u.id = a.user_id order by a.id desc limit 300`));

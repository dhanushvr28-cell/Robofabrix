import { z } from "zod";
import { label, PRIORITIES, REPAIR_STEPS, TICKET_KINDS, TICKET_STATUS } from "../../shared/constants.ts";
import { audit, body, f, fail, idParam, like, limit, nextNumber, query, route, type Ctx, type Tx } from "../core.ts";
import { mail, mailShop } from "../mail.ts";

const say = (tx: Tx, ticket: number, user: number | null, text: string, internal = false) => tx`insert into ticket_messages (ticket_id, user_id, body, internal) values (${ticket}, ${user}, ${text}, ${internal})`;
const text = f.req(4000);

// ---- customers ----
route("get", "/account/tickets", "user", async (c) => c.json(await c.get("sql")`select t.id, t.code, t.kind, t.subject, t.status, t.repair_status, t.updated_at, b.number as order from tickets t left join bills b on b.id = t.bill_id where t.user_id = ${c.get("user")!.id} order by (t.status in ('resolved','closed')), t.updated_at desc limit 100`));

route("post", "/account/tickets", "user", async (c) => {
  const b = await body(c, z.strictObject({ kind: z.enum(TICKET_KINDS), subject: f.req(140), message: text, order_id: z.number().int().positive().nullable().default(null) })), sql = c.get("sql"), me = c.get("user")!;
  await limit(sql, `ticket:${me.id}`, 10, 3600);
  const t = await sql.begin(async (tx) => {
    if (b.order_id) { const [o] = await tx`select 1 from bills where id = ${b.order_id} and user_id = ${me.id}`; if (!o) fail(404, "We couldn't find that order."); }
    const code = await nextNumber(tx, "ticket");
    const [t] = await tx`insert into tickets (code, user_id, bill_id, kind, subject, repair_status) values (${code}, ${me.id}, ${b.order_id}, ${b.kind}, ${b.subject}, ${b.kind === "repair" ? "requested" : ""}) returning id, code`;
    await say(tx, t!.id, me.id, b.message);
    return t!;
  });
  await mailShop(c, `New support ticket ${t.code}`, `${me.name}: ${b.subject}\n\n${b.message}\n\n${c.env.APP_URL}/admin/support/${t.id}`);
  return c.json(t, 201);
});

route("get", "/account/tickets/:id", "user", async (c) => {
  const sql = c.get("sql"), id = idParam(c), me = c.get("user")!;
  const [t] = await sql`select t.id, t.code, t.kind, t.subject, t.status, t.repair_status, t.created_at, t.bill_id, b.number as order from tickets t left join bills b on b.id = t.bill_id where t.id = ${id} and t.user_id = ${me.id}`; // the owner check
  if (!t) fail(404, "We couldn't find that ticket.");
  // Notes between staff are left out here, on the server.
  const messages = await sql`select m.id, m.body, m.created_at, (m.user_id = ${me.id}) as mine, case when m.user_id = ${me.id} then 'You' when m.user_id is null then 'Update' else split_part(u.name, ' ', 1) end as name from ticket_messages m left join users u on u.id = m.user_id where m.ticket_id = ${id} and not m.internal order by m.id`;
  return c.json({ ...t, messages });
});

route("post", "/account/tickets/:id/reply", "user", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject({ message: text })), sql = c.get("sql"), me = c.get("user")!;
  await limit(sql, `reply:${me.id}`, 40, 3600);
  await sql.begin(async (tx) => {
    const [t] = await tx`update tickets set status = case when status = 'with_admin' then 'with_admin' when admin_id is not null then 'with_admin' else 'open' end, updated_at = now() where id = ${id} and user_id = ${me.id} and status <> 'closed' returning id`;
    if (!t) fail(409, "This ticket is closed. Open a new one and we'll help.");
    await say(tx, id, me.id, b.message);
  });
  return c.json({ ok: true });
});
route("post", "/account/tickets/:id/close", "user", async (c) => {
  const [t] = await c.get("sql")`update tickets set status = 'closed', updated_at = now() where id = ${idParam(c)} and user_id = ${c.get("user")!.id} returning id`;
  if (!t) fail(404, "We couldn't find that ticket.");
  return c.json({ ok: true });
});

// ---- the team ----
async function list(c: Ctx) {
  const q = query(c, z.strictObject({ search: f.text(80).default(""), status: z.enum(["", "active", ...TICKET_STATUS]).default(""), kind: z.enum(["", ...TICKET_KINDS]).default(""), mine: z.enum(["", "1"]).default(""), page: f.page })), sql = c.get("sql"), me = c.get("user")!, size = 30;
  const where = sql`true ${q.status === "active" ? sql`and t.status not in ('resolved','closed')` : q.status ? sql`and t.status = ${q.status}` : sql``} ${q.kind ? sql`and t.kind = ${q.kind}` : sql``} ${q.mine ? sql`and (t.technician_id = ${me.id} or t.admin_id = ${me.id})` : sql``}
    ${q.search ? sql`and (t.code ilike ${like(q.search)} or t.subject ilike ${like(q.search)} or u.name ilike ${like(q.search)} or u.phone ilike ${like(q.search)} or b.number ilike ${like(q.search)})` : sql``}`;
  const from = sql`from tickets t join users u on u.id = t.user_id left join bills b on b.id = t.bill_id left join users a on a.id = t.admin_id left join users w on w.id = t.technician_id`;
  const [n] = await sql`select count(*)::int as n ${from} where ${where}`;
  const items = await sql`select t.id, t.code, t.kind, t.subject, t.status, t.priority, t.repair_status, t.created_at, t.updated_at, u.name as customer, u.phone, b.number as order, a.name as admin, w.name as technician, t.technician_id ${from} where ${where}
    order by (t.status in ('resolved','closed')), case t.priority when 'high' then 0 when 'medium' then 1 else 2 end, t.updated_at limit ${size} offset ${(q.page - 1) * size}`;
  const [s] = await sql`select count(*) filter (where status = 'open')::int as open, count(*) filter (where status = 'with_admin')::int as with_admin, count(*) filter (where status = 'waiting')::int as waiting, count(*) filter (where status in ('resolved','closed'))::int as done, count(*) filter (where kind = 'repair' and status not in ('resolved','closed'))::int as repairs from tickets`;
  return c.json({ items, page: q.page, pages: Math.max(1, Math.ceil(n!.n / size)), summary: s });
}
async function one(c: Ctx) {
  const sql = c.get("sql"), id = idParam(c);
  const [t] = await sql`select t.id, t.code, t.kind, t.subject, t.status, t.priority, t.repair_status, t.created_at, t.updated_at, t.bill_id, t.admin_id, t.technician_id, u.name as customer, u.phone, u.email, b.number as order, b.status as order_status, b.payment_status, b.total_paise, a.name as admin, w.name as technician
    from tickets t join users u on u.id = t.user_id left join bills b on b.id = t.bill_id left join users a on a.id = t.admin_id left join users w on w.id = t.technician_id where t.id = ${id}`;
  if (!t) fail(404, "That ticket no longer exists.");
  const messages = await sql`select m.id, m.body, m.internal, m.created_at, coalesce(u.name, 'Update') as name, coalesce(u.role, '') as role from ticket_messages m left join users u on u.id = m.user_id where m.ticket_id = ${id} order by m.id`;
  return c.json({ ...t, messages });
}
route("get", "/admin/support", "support", list);
route("get", "/admin/support/:id", "support", one);
route("get", "/tech/tickets", "tech", list);
route("get", "/tech/tickets/:id", "tech", one);

route("post", "/admin/support/:id/reply", "support", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject({ message: text, internal: z.boolean().default(false), resolve: z.boolean().default(false) })), sql = c.get("sql");
  const t = await sql.begin(async (tx) => {
    const [t] = await tx`select t.code, t.subject, t.status, u.email from tickets t join users u on u.id = t.user_id where t.id = ${id} for update of t`;
    if (!t) fail(404, "That ticket no longer exists.");
    if (t.status === "closed" && !b.internal) fail(409, "This ticket is closed. Reopen it first.");
    await say(tx, id, c.get("user")!.id, b.message, b.internal);
    await tx`update tickets set updated_at = now(), status = ${b.internal ? t.status : b.resolve ? "resolved" : "waiting"} where id = ${id}`;
    await audit(c, tx, b.internal ? "noted" : b.resolve ? "resolved" : "answered", "ticket", t.code);
    return t;
  });
  if (!b.internal) mail(c, t.email, `Re: ${t.subject} (${t.code})`, `${b.message}\n\nAnswer here: ${c.env.APP_URL}/account/tickets/${id}`);
  return c.json({ ok: true });
});

// Repairs are approved and given to a technician here. A technician can't do either.
route("patch", "/admin/support/:id", "support", async (c) => {
  const id = idParam(c), sql = c.get("sql"), b = await body(c, z.strictObject({ status: z.enum(TICKET_STATUS), priority: z.enum(PRIORITIES), admin_id: z.number().int().positive().nullable(), technician_id: z.number().int().positive().nullable(), repair: z.enum(["approved", "declined"]) }).partial());
  if (!Object.keys(b).length) fail(400, "Nothing to change.");
  await sql.begin(async (tx) => {
    const [t] = await tx`select code, kind, repair_status, technician_id from tickets where id = ${id} for update`;
    if (!t) fail(404, "That ticket no longer exists.");
    const is = async (who: number | null | undefined, role: string) => { if (who && !(await tx`select 1 from users where id = ${who} and role = ${role} and active`).length) fail(400, `Choose an active ${role}.`); };
    await is(b.admin_id, "admin"); await is(b.technician_id, "technician");
    if (b.repair) {
      if (t.kind !== "repair" || !["requested", "declined"].includes(t.repair_status)) fail(409, "This repair has already been decided.");
      if (b.repair === "approved" && !(b.technician_id ?? t.technician_id)) fail(400, "Choose the technician who will do the repair.");
      await say(tx, id, null, b.repair === "approved" ? "Your repair is approved. We'll tell you here how to get the part to us." : "We can't take this repair. See our reply for the reason.");
    }
    const { repair, ...plain } = b, set = { ...plain, ...(repair ? { repair_status: repair } : {}), updated_at: new Date().toISOString() };
    await tx`update tickets set ${tx(set as unknown as Record<string, string>)} where id = ${id}`;
    const nameOf = async (who: number | null | undefined) => (who === null ? "nobody" : who ? ((await tx`select name from users where id = ${who}`)[0]?.name as string) : undefined);
    await audit(c, tx, "updated", "ticket", t.code, { ticket: t.code, status: b.status, priority: b.priority, repair: b.repair, technician: await nameOf(b.technician_id), admin: await nameOf(b.admin_id) });
  });
  return c.json({ ok: true });
});

// ---- technicians: they watch tickets and take them to an admin. They can't answer the customer, close a ticket or change anything because of one. ----
route("get", "/tech/admins", "tech", async (c) => c.json(await c.get("sql")`select id, name from users where role = 'admin' and active order by name`));

route("post", "/tech/tickets/:id/note", "tech", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject({ message: text }));
  await c.get("sql").begin(async (tx) => {
    const [t] = await tx`select code from tickets where id = ${id}`;
    if (!t) fail(404, "That ticket no longer exists.");
    await say(tx, id, c.get("user")!.id, b.message, true);
    await audit(c, tx, "noted", "ticket", t.code);
  });
  return c.json({ ok: true });
});

route("post", "/tech/tickets/:id/escalate", "tech", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject({ admin_id: z.number().int().positive(), message: text })), me = c.get("user")!;
  const out = await c.get("sql").begin(async (tx) => {
    const [a] = await tx`select name, email from users where id = ${b.admin_id} and role = 'admin' and active`;
    if (!a) fail(400, "Choose an active admin.");
    const [t] = await tx`update tickets set status = 'with_admin', admin_id = ${b.admin_id}, technician_id = coalesce(technician_id, ${me.role === "technician" ? me.id : null}), updated_at = now() where id = ${id} and status not in ('resolved','closed') returning code, subject`;
    if (!t) fail(409, "This ticket is already finished.");
    await say(tx, id, me.id, `For ${a.name}: ${b.message}`, true);
    await audit(c, tx, "took ticket to an admin", "ticket", t.code, { ticket: t.code, admin: a.name });
    return { ...t, email: a.email } as unknown as { code: string; subject: string; email: string };
  });
  mail(c, out.email, `${out.code} needs you: ${out.subject}`, `${me.name} wrote:\n\n${b.message}\n\n${c.env.APP_URL}/admin/support/${id}`);
  return c.json({ ok: true });
});

route("post", "/tech/tickets/:id/repair", "tech", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject({ step: z.enum(REPAIR_STEPS), note: f.text(1000).default("") })), me = c.get("user")!;
  const out = await c.get("sql").begin(async (tx) => {
    const [t] = await tx`select t.code, t.repair_status, t.technician_id, t.status, u.email from tickets t join users u on u.id = t.user_id where t.id = ${id} and t.kind = 'repair' for update of t`;
    if (!t || (me.role !== "admin" && t.technician_id !== me.id)) fail(404, "That repair isn't assigned to you.");
    if (["resolved", "closed"].includes(t.status)) fail(409, "This ticket is already finished.");
    const order = ["approved", ...REPAIR_STEPS] as string[], at = order.indexOf(t.repair_status), to = order.indexOf(b.step);
    if (at < 0) fail(409, "An admin has to approve this repair first.");
    if (to <= at) fail(409, `This repair is already at “${label(t.repair_status)}”.`);
    await tx`update tickets set repair_status = ${b.step}, updated_at = now() where id = ${id}`;
    await say(tx, id, null, `Repair update: ${label(b.step).toLowerCase()}.`);
    if (b.note) await say(tx, id, me.id, b.note, true);
    await audit(c, tx, `repair ${b.step}`, "ticket", t.code, { note: b.note || undefined });
    return t;
  });
  mail(c, out.email, `Your repair ${out.code}`, `Your repair is now: ${label(b.step).toLowerCase()}.\n\n${c.env.APP_URL}/account/tickets/${id}`);
  return c.json({ ok: true });
});

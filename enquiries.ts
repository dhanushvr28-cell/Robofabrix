import { z } from "zod";
import { CHANNELS, ENQUIRY_STATUS, SOURCES } from "../../shared/constants.ts";
import { audit, body, f, fail, idParam, like, nextNumber, query, route } from "../core.ts";

const fields = {
  customer_name: f.req(120), phone: f.optPhone, email: z.union([z.literal(""), f.email]), city: f.text(80), channel: z.enum(CHANNELS), source: z.enum(SOURCES),
  customer_type: z.enum(["b2b", "b2c"]), gstin: f.gstin, value_paise: f.paise, message: f.text(2000), remarks: f.text(2000), assigned_to: z.number().int().positive().nullable(),
};

route("get", "/admin/enquiries", "enquiries", async (c) => {
  const sql = c.get("sql");
  const q = query(c, z.strictObject({
    search: f.text(80).default(""), status: z.enum(["", ...ENQUIRY_STATUS]).default(""), channel: z.enum(["", ...CHANNELS]).default(""), source: z.enum(["", ...SOURCES]).default(""),
    dropped: z.enum(["", "1"]).default(""), page: f.page, size: f.size,
  }));
  const where = sql`${q.dropped ? sql`e.status = 'dropped'` : sql`e.status <> 'dropped'`}
    ${q.status ? sql`and e.status = ${q.status}` : sql``} ${q.channel ? sql`and e.channel = ${q.channel}` : sql``} ${q.source ? sql`and e.source = ${q.source}` : sql``}
    ${q.search ? sql`and (e.customer_name ilike ${like(q.search)} or e.phone ilike ${like(q.search)} or e.code ilike ${like(q.search)} or e.city ilike ${like(q.search)} or e.remarks ilike ${like(q.search)})` : sql``}`;
  const [t] = await sql`select count(*)::int as total from enquiries e where ${where}`;
  const items = await sql`select e.id, e.code, e.enquiry_date, e.customer_name, e.phone, e.email, e.city, e.channel, e.source, e.customer_type, e.gstin, e.status, e.value_paise, e.message, e.remarks, e.drop_reason, e.assigned_to, u.name as assignee,
      (select json_agg(json_build_object('id', b.id, 'number', b.number, 'payment_status', b.payment_status) order by b.id) from bills b where b.enquiry_id = e.id) as bills
    from enquiries e left join users u on u.id = e.assigned_to where ${where} order by e.id desc limit ${q.size} offset ${(q.page - 1) * q.size}`;
  const [s] = await sql`select count(*)::int as total, count(*) filter (where status not in ('dropped','completed'))::int as active,
      coalesce(sum(value_paise) filter (where status not in ('dropped','completed')),0)::bigint as pipeline_paise,
      count(*) filter (where status in ('approved','completed'))::int as approved, count(*) filter (where status in ('in_progress','testing'))::int as working,
      count(*) filter (where status = 'dropped')::int as dropped from enquiries`;
  return c.json({ items, total: t!.total, page: q.page, pages: Math.max(1, Math.ceil(t!.total / q.size)), summary: s });
});

route("post", "/admin/enquiries", "enquiries", async (c) => {
  const b = await body(c, z.strictObject({ ...fields, phone: f.optPhone.default(""), email: fields.email.default(""), city: fields.city.default(""), gstin: f.gstin.default(""), value_paise: f.paise.default(0), message: fields.message.default(""), remarks: fields.remarks.default(""), assigned_to: fields.assigned_to.default(null) }));
  const r = await c.get("sql").begin(async (tx) => {
    const code = await nextNumber(tx, "enquiry");
    const [e] = await tx`insert into enquiries ${tx({ ...b, code })} returning id, code`;
    await audit(c, tx, "added", "enquiry", code);
    return e;
  });
  return c.json(r, 201);
});

route("patch", "/admin/enquiries/:id", "enquiries", async (c) => {
  const id = idParam(c), sql = c.get("sql");
  const b = await body(c, z.strictObject({ ...fields, status: z.enum(ENQUIRY_STATUS), drop_reason: f.text(300) }).partial());
  if (!Object.keys(b).length) fail(400, "Nothing to change.");
  const [r] = await sql`update enquiries set ${sql(b as Record<string, string>)} where id = ${id} returning code`;
  if (!r) fail(404, "That enquiry no longer exists.");
  await audit(c, sql, "edited", "enquiry", r.code, { status: b.status });
  return c.json({ ok: true });
});

route("delete", "/admin/enquiries/:id", "admin", async (c) => {
  const [r] = await c.get("sql")`delete from enquiries where id = ${idParam(c)} returning code`;
  if (!r) fail(404, "That enquiry no longer exists.");
  await audit(c, c.get("sql"), "deleted", "enquiry", r.code);
  return c.json({ ok: true });
});

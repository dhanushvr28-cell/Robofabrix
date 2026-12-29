import { z } from "zod";
import { CHANNELS, INVOICE_STATUS, PAYMENT_MODES } from "../../shared/constants.ts";
import { createBill, linesFor, returnStock, takeStock, type Line } from "../billing.ts";
import { audit, body, can, f, fail, idParam, like, nextNumber, query, route } from "../core.ts";

const STATUSES = ["quotation", ...INVOICE_STATUS] as const;

route("get", "/admin/bills", "bills", async (c) => {
  const sql = c.get("sql"), pnl = can(c.get("user"), "pnl");
  const q = query(c, z.strictObject({ search: f.text(80).default(""), status: z.enum(["", ...STATUSES]).default(""), type: z.enum(["", "b2b", "b2c"]).default(""), payment: z.enum(["", "unpaid", "paid", "refunded"]).default(""), ...f.range, page: f.page, size: f.size }));
  const range = sql`${q.from ? sql`and b.bill_date >= ${q.from}::date` : sql``} ${q.to ? sql`and b.bill_date <= ${q.to}::date` : sql``}`;
  const where = sql`true ${range} ${q.status ? sql`and b.status = ${q.status}` : sql``} ${q.type ? sql`and b.customer_type = ${q.type}` : sql``} ${q.payment ? sql`and b.payment_status = ${q.payment}` : sql``}
    ${q.search ? sql`and (b.customer_name ilike ${like(q.search)} or b.number ilike ${like(q.search)} or b.gstin ilike ${like(q.search)} or b.phone ilike ${like(q.search)})` : sql``}`;
  const [t] = await sql`select count(*)::int as total from bills b where ${where}`;
  const items = await sql`select b.id, b.number, b.kind, b.origin, b.bill_date, b.customer_name, b.customer_type, b.gstin, b.phone, b.city, b.total_paise, b.status, b.payment_status, b.payment_mode, b.channel, e.code as enquiry, coalesce(u.name, 'Website') as made_by
    from bills b left join enquiries e on e.id = b.enquiry_id left join users u on u.id = b.created_by where ${where} order by b.id desc limit ${q.size} offset ${(q.page - 1) * q.size}`;
  const [s] = await sql`select
      coalesce(sum(b.total_paise) filter (where b.kind = 'invoice' and b.status not in ('cancelled','refunded')),0)::bigint as sales_paise,
      coalesce(sum(b.total_paise) filter (where b.kind = 'invoice' and b.status not in ('cancelled','refunded') and b.payment_status = 'unpaid'),0)::bigint as due_paise,
      coalesce(sum(b.total_paise) filter (where b.kind = 'quotation'),0)::bigint as quoted_paise,
      coalesce(sum(b.total_paise) filter (where b.status in ('cancelled','refunded')),0)::bigint as reversed_paise from bills b where true ${range}`;
  let margin: number | null = null;
  if (pnl) {
    const [m] = await sql`select coalesce(sum(i.total_paise - i.tax_paise - coalesce(i.unit_cost_paise,0) * i.qty),0)::bigint as m from bill_items i join bills b on b.id = i.bill_id where b.kind = 'invoice' and b.status not in ('cancelled','refunded') ${range}`;
    margin = m!.m;
  }
  return c.json({ items, total: t!.total, page: q.page, pages: Math.max(1, Math.ceil(t!.total / q.size)), summary: { ...s, margin_paise: margin } });
});

route("get", "/admin/bills/:id", "bills", async (c) => {
  const sql = c.get("sql"), id = idParam(c);
  const [b] = await sql`select b.id, b.number, b.kind, b.origin, b.bill_date, b.customer_name, b.customer_type, b.gstin, b.phone, b.email, b.address, b.city, b.state, b.pincode, b.channel, b.status, b.payment_status, b.payment_mode, b.tax_paise, b.total_paise, b.remarks, b.razorpay_payment_id, e.code as enquiry from bills b left join enquiries e on e.id = b.enquiry_id where b.id = ${id}`;
  if (!b) fail(404, "That bill no longer exists.");
  const items = await sql`select id, product_id, name, sku, hsn, qty, unit_price_paise, gst_rate, total_paise, tax_paise from bill_items where bill_id = ${id} order by id`;
  return c.json({ ...b, items });
});

route("post", "/admin/bills", "bills", async (c) => {
  const b = await body(c, z.strictObject({
    kind: z.enum(["quotation", "invoice"]), channel: z.enum(CHANNELS), customer_type: z.enum(["b2b", "b2c"]), customer_name: f.req(120), phone: f.optPhone.default(""), email: z.union([z.literal(""), f.email]).default(""),
    gstin: f.gstin.default(""), address: f.text(300).default(""), city: f.text(80).default(""), state: f.text(80).default(""), pincode: f.pincode.or(z.literal("")).default(""),
    payment_mode: z.enum(["", ...PAYMENT_MODES]).default(""), paid: z.boolean().default(false), remarks: f.text(1000).default(""), enquiry_id: z.number().int().positive().nullable().default(null),
    items: z.array(z.strictObject({ product_id: z.number().int().positive().nullable(), name: f.text(200).default(""), qty: z.number().int().min(1).max(100000), unit_price_paise: f.paise, gst_rate: z.number().min(0).max(40).default(18) })).min(1).max(100),
  }));
  const me = c.get("user")!;
  const r = await c.get("sql").begin(async (tx) => {
    const stocked = await linesFor(tx, b.items.filter((i) => i.product_id !== null).map((i) => ({ product_id: i.product_id!, qty: i.qty })), false);
    const lines: Line[] = b.items.map((i) => {
      if (i.product_id !== null) return { ...stocked.find((s) => s.product_id === i.product_id)!, unit_price_paise: i.unit_price_paise };
      if (!i.name) fail(400, "Give every custom line a name.");
      return { product_id: null, name: i.name, sku: "", hsn: "", category: "Services", qty: i.qty, unit_price_paise: i.unit_price_paise, gst_rate: i.gst_rate, unit_cost_paise: null, quote_only: false };
    });
    const { kind, items: _, paid, ...head } = b;
    const made = await createBill(tx, kind, { ...head, origin: "counter", user_id: null, payment_status: kind === "invoice" && paid ? "paid" : "unpaid", created_by: me.id }, lines, kind === "quotation" ? "quotation" : "confirmed");
    if (b.enquiry_id) await tx`update enquiries set status = ${kind === "quotation" ? "quotation" : "approved"}, value_paise = ${made.total_paise} where id = ${b.enquiry_id} and status in ('new','contacted','quotation','approved')`;
    await audit(c, tx, `created ${kind}`, "bill", made.id, { number: made.number, total_paise: made.total_paise });
    return made;
  });
  return c.json(r, 201);
});

route("post", "/admin/bills/:id/invoice", "bills", async (c) => {
  const id = idParam(c), me = c.get("user")!;
  const number = await c.get("sql").begin(async (tx) => {
    const [b] = await tx`select number, enquiry_id from bills where id = ${id} and kind = 'quotation' for update`;
    if (!b) fail(409, "Only a quotation can be turned into an invoice.");
    const number = await nextNumber(tx, "invoice");
    await tx`update bills set kind = 'invoice', status = 'confirmed', number = ${number}, bill_date = (now() at time zone 'Asia/Kolkata')::date, remarks = trim(remarks || ' From quotation ' || ${b.number}::text) where id = ${id}`;
    await takeStock(tx, id, number, me.id);
    if (b.enquiry_id) await tx`update enquiries set status = 'approved' where id = ${b.enquiry_id} and status in ('new','contacted','quotation')`;
    await audit(c, tx, "invoiced quotation", "bill", id, { from: b.number, number });
    return number;
  });
  return c.json({ number });
});

route("patch", "/admin/bills/:id", "bills", async (c) => {
  const id = idParam(c), me = c.get("user")!;
  const b = await body(c, z.strictObject({ status: z.enum(INVOICE_STATUS).optional(), payment_status: z.enum(["unpaid", "paid"]).optional(), payment_mode: z.enum(["", ...PAYMENT_MODES]).optional() }));
  await c.get("sql").begin(async (tx) => {
    const [o] = await tx`select number, kind, status, payment_status, payment_mode from bills where id = ${id} for update`;
    if (!o) fail(404, "That bill no longer exists.");
    if (o.kind === "quotation") fail(409, "Turn this quotation into an invoice first.");
    if (["cancelled", "refunded"].includes(o.status)) fail(409, "This bill is closed and can't be changed.");
    if (b.status === "refunded" && me.role !== "admin") fail(403, "Only an admin can refund a bill.");
    if (b.status === "refunded" && o.payment_status !== "paid") fail(409, "This bill hasn't been paid, so cancel it instead.");
    if (b.status === "cancelled" && o.payment_status === "paid") fail(409, "This bill is paid, so refund it instead.");
    const pay = b.status === "refunded" ? "refunded" : (b.payment_status ?? o.payment_status);
    await tx`update bills set status = ${b.status ?? o.status}, payment_status = ${pay}, payment_mode = ${b.payment_mode ?? o.payment_mode} where id = ${id}`;
    if (b.status === "cancelled" || b.status === "refunded") await returnStock(tx, id, o.number, me.id);
    await audit(c, tx, "updated", "bill", id, { number: o.number, status: b.status, payment: b.payment_status });
  });
  return c.json({ ok: true });
});

route("delete", "/admin/bills/:id", "admin", async (c) => {
  const id = idParam(c);
  const [r] = await c.get("sql")`delete from bills where id = ${id} and kind = 'quotation' returning number`;
  if (!r) fail(409, "Only quotations can be deleted. Cancel an invoice instead, so your numbering stays complete.");
  await audit(c, c.get("sql"), "deleted", "bill", id, { number: r.number });
  return c.json({ ok: true });
});

import { z } from "zod";
import { CHANNELS, INVOICE_STATUS, PAYMENT_MODES } from "../../shared/constants.ts";
import { createBill, event, linesFor, retax, returnStock, takeStock, type Line } from "../billing.ts";
import { audit, body, can, f, fail, idParam, like, nextNumber, query, route } from "../core.ts";
import { mail, rupees } from "../mail.ts";
import { refund } from "../razorpay.ts";

const STATUSES = ["quotation", ...INVOICE_STATUS] as const;

route("get", "/admin/bills", "bills", async (c) => {
  const sql = c.get("sql"), pnl = can(c.get("user"), "pnl");
  const q = query(c, z.strictObject({ search: f.text(80).default(""), status: z.enum(["", ...STATUSES]).default(""), type: z.enum(["", "b2b", "b2c"]).default(""), payment: z.enum(["", "unpaid", "paid", "refunded", "check"]).default(""), ...f.range, page: f.page, size: f.size }));
  const range = sql`${q.from ? sql`and b.bill_date >= ${q.from}::date` : sql``} ${q.to ? sql`and b.bill_date <= ${q.to}::date` : sql``}`;
  const where = sql`true ${range} ${q.status ? sql`and b.status = ${q.status}` : sql``} ${q.type ? sql`and b.customer_type = ${q.type}` : sql``} ${q.payment === "check" ? sql`and b.payment_status = 'unpaid' and b.payment_ref <> '' and b.status not in ('cancelled','refunded')` : q.payment ? sql`and b.payment_status = ${q.payment}` : sql``}
    ${q.search ? sql`and (b.customer_name ilike ${like(q.search)} or b.number ilike ${like(q.search)} or b.gstin ilike ${like(q.search)} or b.payment_ref ilike ${like(q.search)} or b.phone ilike ${like(q.search)})` : sql``}`;
  const [t] = await sql`select count(*)::int as total from bills b where ${where}`;
  const items = await sql`select b.id, b.number, b.kind, b.origin, b.bill_date, b.customer_name, b.customer_type, b.gstin, b.phone, b.city, b.total_paise, b.status, b.payment_status, b.payment_mode, b.payment_ref, b.channel, e.code as enquiry, coalesce(u.name, 'Website') as made_by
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
  const [b] = await sql`select b.id, b.number, b.kind, b.origin, b.bill_date, b.customer_name, b.customer_type, b.gstin, b.phone, b.email, b.address, b.city, b.state, b.pincode, b.channel, b.status, b.payment_status, b.payment_mode, b.tax_paise, b.total_paise, b.remarks, b.razorpay_payment_id, b.seller_gstin, b.payment_ref, b.courier, b.tracking, b.refund_id, b.user_id, (select c.number from bills c where b.payment_ref <> '' and c.payment_ref = b.payment_ref and c.id <> b.id limit 1) as same_ref, e.code as enquiry from bills b left join enquiries e on e.id = b.enquiry_id where b.id = ${id}`;
  if (!b) fail(404, "That bill no longer exists.");
  const items = await sql`select id, product_id, name, sku, hsn, qty, unit_price_paise, gst_rate, total_paise, tax_paise from bill_items where bill_id = ${id} order by id`;
  const events = await sql`select v.what, v.note, v.created_at, u.name as by from bill_events v left join users u on u.id = v.by_id where v.bill_id = ${id} order by v.id`;
  return c.json({ ...b, items, events });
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
    await retax(tx, id);
    await takeStock(tx, id, number, me.id);
    await event(tx, id, "confirmed", `From quotation ${b.number}`, me.id);
    if (b.enquiry_id) await tx`update enquiries set status = 'approved' where id = ${b.enquiry_id} and status in ('new','contacted','quotation')`;
    await audit(c, tx, "invoiced quotation", "bill", id, { from: b.number, number });
    return number;
  });
  return c.json({ number });
});

route("patch", "/admin/bills/:id", "bills", async (c) => {
  const id = idParam(c), me = c.get("user")!;
  const b = await body(c, z.strictObject({
    status: z.enum(INVOICE_STATUS).optional(), payment_status: z.enum(["unpaid", "paid"]).optional(), payment_mode: z.enum(["", ...PAYMENT_MODES]).optional(),
    courier: f.text(80).optional(), tracking: f.text(80).optional(), /** The reference the customer gave doesn't match any money we received. */ reject_reference: z.literal(true).optional(), refunded_by_hand: z.boolean().optional(),
  }));
  const out = await c.get("sql").begin(async (tx) => {
    const [o] = await tx`select number, kind, status, payment_status, payment_mode, payment_ref, courier, tracking, email, user_id, total_paise, razorpay_payment_id from bills where id = ${id} for update`;
    if (!o) fail(404, "That bill no longer exists.");
    if (o.kind === "quotation") fail(409, "Turn this quotation into an invoice first.");
    // A payment can land just after an order is cancelled. That one still has to be refunded.
    const late = o.status === "cancelled" && o.payment_status === "paid" && b.status === "refunded";
    if (["cancelled", "refunded"].includes(o.status) && !late) fail(409, "This bill is closed and can't be changed.");
    if (b.status === "refunded" && me.role !== "admin") fail(403, "Only an admin can refund a bill.");
    if (b.status === "refunded" && o.payment_status !== "paid") fail(409, "This bill hasn't been paid, so cancel it instead.");
    if (b.status === "cancelled" && o.payment_status === "paid") fail(409, "This bill is paid, so refund it instead.");
    if (o.razorpay_payment_id && b.payment_status === "unpaid") fail(409, "Razorpay has this payment, so it can't be marked unpaid. Refund it instead.");
    const status = b.status ?? o.status, pay = b.status === "refunded" ? "refunded" : (b.payment_status ?? o.payment_status), courier = b.courier ?? o.courier, tracking = b.tracking ?? o.tracking;
    const refundId = b.status === "refunded" && o.razorpay_payment_id ? (b.refunded_by_hand ? "by hand" : await refund(c, o.razorpay_payment_id, o.number)) : "";
    await tx`update bills set status = ${status}, payment_status = ${pay}, payment_mode = ${b.payment_mode ?? o.payment_mode}, courier = ${courier}, tracking = ${tracking}, payment_ref = ${b.reject_reference ? "" : o.payment_ref}, refund_id = ${refundId},
      paid_at = case when ${pay} = 'paid' then coalesce(paid_at, now()) when ${pay} = 'unpaid' then null else paid_at end where id = ${id}`;
    if (b.status === "cancelled" || b.status === "refunded") await returnStock(tx, id, o.number, me.id);
    const sent = [courier, tracking].filter(Boolean).join(", ");
    if (status !== o.status) await event(tx, id, status, status === "shipped" ? sent : "", me.id);
    else if (courier !== o.courier || tracking !== o.tracking) await event(tx, id, "tracking", sent, me.id);
    if (pay !== o.payment_status && pay !== "refunded") await event(tx, id, pay, "", me.id);
    if (b.reject_reference) await event(tx, id, "payment not found", `We couldn't find a payment with reference ${o.payment_ref}`, me.id);
    await audit(c, tx, "updated", "bill", id, { number: o.number, status: b.status, payment: b.payment_status, refund: refundId || undefined, rejected_reference: b.reject_reference ? o.payment_ref : undefined });
    return { now: status as string, pay: pay as string, sent, number: o.number as string, status: o.status as string, payment_status: o.payment_status as string, payment_ref: o.payment_ref as string, email: o.email as string, user_id: o.user_id as number | null, total_paise: o.total_paise as number };
  });
  const link = `${c.env.APP_URL}/account/orders/${id}`;
  if (out.user_id) {
    if (out.now !== out.status && ["confirmed", "shipped", "delivered", "cancelled", "refunded"].includes(out.now)) mail(c, out.email, `Order ${out.number} is ${out.now}`, `Your order ${out.number} is now ${out.now}.${out.now === "shipped" && out.sent ? ` Sent with ${out.sent}.` : ""}\n\n${link}`);
    else if (out.pay === "paid" && out.payment_status !== "paid") mail(c, out.email, `Payment received for ${out.number}`, `We've received ${rupees(out.total_paise)} for order ${out.number}. Thank you.\n\n${link}`);
    else if (b.reject_reference) mail(c, out.email, `We couldn't find your payment for ${out.number}`, `No payment reached us with the reference ${out.payment_ref}. Please check the number and enter it again:\n\n${link}`);
  }
  return c.json({ ok: true });
});

route("delete", "/admin/bills/:id", "admin", async (c) => {
  const id = idParam(c);
  const [r] = await c.get("sql")`delete from bills where id = ${id} and kind = 'quotation' returning number`;
  if (!r) fail(409, "Only quotations can be deleted. Cancel an invoice instead, so your numbering stays complete.");
  await audit(c, c.get("sql"), "deleted", "bill", id, { number: r.number });
  return c.json({ ok: true });
});

import { z } from "zod";
import { createBill, delivery, linesFor, returnStock } from "../billing.ts";
import { body, f, fail, idParam, limit, route } from "../core.ts";
import { hmacMatches } from "../crypto.ts";

route("patch", "/account/profile", "user", async (c) => {
  const b = await body(c, z.strictObject({ name: f.req(120), phone: f.optPhone, address: f.text(300), city: f.text(80), state: f.text(80), pincode: f.pincode.or(z.literal("")) }));
  await c.get("sql")`update users set name = ${b.name}, phone = ${b.phone}, address = ${b.address}, city = ${b.city}, state = ${b.state}, pincode = ${b.pincode} where id = ${c.get("user")!.id}`;
  return c.json({ ok: true });
});

route("get", "/account/orders", "user", async (c) =>
  c.json(await c.get("sql")`
    select b.id, b.number, b.bill_date, b.status, b.payment_status, b.payment_mode, b.total_paise, (select count(*)::int from bill_items i where i.bill_id = b.id and i.product_id is not null) as items
    from bills b where b.user_id = ${c.get("user")!.id} order by b.id desc limit 100`));

route("get", "/account/orders/:id", "user", async (c) => {
  const sql = c.get("sql"), id = idParam(c);
  const [b] = await sql`
    select id, number, kind, bill_date, status, payment_status, payment_mode, tax_paise, total_paise, customer_name, customer_type, gstin, phone, email, address, city, state, pincode, channel
    from bills where id = ${id} and user_id = ${c.get("user")!.id}`; // the owner check
  if (!b) fail(404, "We couldn't find that order.");
  const items = await sql`select name, sku, hsn, qty, unit_price_paise, gst_rate, total_paise, tax_paise from bill_items where bill_id = ${id} order by id`;
  return c.json({ ...b, items });
});

route("post", "/account/orders", "user", async (c) => {
  // The browser sends only ids and quantities. Prices always come from the database.
  const b = await body(c, z.strictObject({
    items: z.array(z.strictObject({ product_id: z.number().int().positive(), qty: z.number().int().min(1).max(50) })).min(1).max(50),
    name: f.req(120), phone: f.phone, address: f.req(300), city: f.req(80), state: f.req(80), pincode: f.pincode, gstin: f.gstin.default(""),
    payment_mode: z.enum(["cod", "bank_transfer", "razorpay"]),
  }));
  const sql = c.get("sql"), me = c.get("user")!;
  if (b.payment_mode === "razorpay" && !(c.env.RAZORPAY_KEY_ID && c.env.RAZORPAY_KEY_SECRET)) fail(400, "Online payment isn't available yet. Choose another way to pay.");
  await limit(sql, `order:${me.id}`, 20, 3600);
  const order = await sql.begin(async (tx) => {
    const lines = await linesFor(tx, b.items, true);
    const [s] = await tx`select delivery_paise, free_delivery_over_paise from settings`;
    if (lines.reduce((a, l) => a + l.unit_price_paise * l.qty, 0) < s!.free_delivery_over_paise && s!.delivery_paise > 0) lines.push(delivery(s!.delivery_paise));
    return createBill(tx, "invoice", {
      origin: "online", user_id: me.id, enquiry_id: null, channel: "ecommerce", customer_type: b.gstin ? "b2b" : "b2c", customer_name: b.name, phone: b.phone, email: me.email, gstin: b.gstin,
      address: b.address, city: b.city, state: b.state, pincode: b.pincode, payment_mode: b.payment_mode, payment_status: "unpaid", remarks: "", created_by: null,
    }, lines, "placed");
  });
  return c.json(order, 201);
});

route("post", "/account/orders/:id/cancel", "user", async (c) => {
  const id = idParam(c);
  await c.get("sql").begin(async (tx) => {
    const [b] = await tx`update bills set status = 'cancelled' where id = ${id} and user_id = ${c.get("user")!.id} and status = 'placed' and payment_status = 'unpaid' returning number`;
    if (!b) fail(409, "This order can't be cancelled online any more. Contact us and we'll help.");
    await returnStock(tx, id, b.number, null);
  });
  return c.json({ ok: true });
});

route("post", "/account/orders/:id/pay", "user", async (c) => {
  const sql = c.get("sql"), id = idParam(c);
  const { RAZORPAY_KEY_ID: key, RAZORPAY_KEY_SECRET: secret } = c.env;
  if (!key || !secret) fail(503, "Online payment isn't available yet.");
  const [b] = await sql`select id, number, total_paise, razorpay_order_id from bills where id = ${id} and user_id = ${c.get("user")!.id} and status = 'placed' and payment_status = 'unpaid'`;
  if (!b) fail(409, "This order doesn't need a payment.");
  let orderId = b.razorpay_order_id as string | null;
  if (!orderId) {
    const r = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${key}:${secret}`)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount: b.total_paise, currency: "INR", receipt: b.number }),
    });
    if (!r.ok) { console.error("Razorpay order failed", r.status); fail(502, "The payment service didn't respond. Your order is saved, so try paying again in a minute."); }
    orderId = ((await r.json()) as { id: string }).id;
    await sql`update bills set razorpay_order_id = ${orderId} where id = ${id}`;
  }
  return c.json({ key, order_id: orderId, amount: b.total_paise, number: b.number });
});

// Only a message signed with our webhook secret can mark an order as paid.
route("post", "/webhooks/razorpay", "public", async (c) => {
  const secret = c.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) fail(503, "Webhook isn't set up.");
  const raw = await c.req.text();
  if (raw.length > 200_000 || !hmacMatches(secret, raw, c.req.header("x-razorpay-signature") ?? "")) fail(401, "Bad signature.");
  let data: unknown;
  try { data = JSON.parse(raw); } catch { fail(400, "Bad payload."); }
  const event = z.object({ event: z.string(), payload: z.object({ payment: z.object({ entity: z.object({ id: z.string(), order_id: z.string().nullable(), amount: z.number(), currency: z.string() }) }).optional() }) }).safeParse(data);
  if (!event.success || event.data.event !== "payment.captured" || !event.data.payload.payment) return c.json({ ok: true });
  const pay = event.data.payload.payment.entity;
  await c.get("sql").begin(async (tx) => {
    const [fresh] = await tx`insert into webhook_events (id) values (${pay.id}) on conflict do nothing returning id`;
    if (!fresh) return;
    const [b] = await tx`update bills set payment_status = 'paid', razorpay_payment_id = ${pay.id} where razorpay_order_id = ${pay.order_id} and total_paise = ${pay.amount} and payment_status = 'unpaid' and ${pay.currency} = 'INR' returning id, status, number`;
    if (!b) return void console.error("Payment did not match an unpaid order", pay.id);
    await tx`insert into audit_log (action, entity, entity_id, detail) values ('payment received', 'bill', ${String(b.id)}, ${tx.json({ number: b.number, payment: pay.id })})`;
  });
  return c.json({ ok: true });
});

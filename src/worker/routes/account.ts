import { z } from "zod";
import { label, STATE_NAMES } from "../../shared/constants.ts";
import { createBill, delivery, event, linesFor, returnStock } from "../billing.ts";
import { body, f, fail, idParam, limit, route, type Ctx, type Tx } from "../core.ts";
import { hmacMatches } from "../crypto.ts";
import { mail, mailShop, rupees } from "../mail.ts";
import { capturedPayment, markPaid, razorpay, razorpayKeys } from "../razorpay.ts";
import { secrets } from "../vault.ts";

const MODE = z.enum(["cod", "upi", "bank_transfer", "razorpay"]);
/** Refuses a way to pay that the admin has turned off. */
async function allowMode(c: Ctx, tx: Tx, mode: z.infer<typeof MODE>, total: number) {
  const [s] = await tx`select cod_on, cod_limit_paise, upi_on, bank_on, online_on from settings`;
  const on = { cod: s!.cod_on, upi: s!.upi_on, bank_transfer: s!.bank_on, razorpay: s!.online_on }[mode];
  if (!on || (mode === "razorpay" && !(await razorpayKeys(c)))) fail(400, `${label(mode)} isn't available right now. Choose another way to pay.`);
  if (mode === "cod" && s!.cod_limit_paise > 0 && total > s!.cod_limit_paise) fail(400, `Cash on delivery is for orders up to ${rupees(s!.cod_limit_paise)}. Choose another way to pay.`);
}

route("patch", "/account/profile", "user", async (c) => {
  const b = await body(c, z.strictObject({ name: f.req(120), phone: f.optPhone, address: f.text(300), city: f.text(80), state: f.text(80), pincode: f.pincode.or(z.literal("")) }));
  await c.get("sql")`update users set name = ${b.name}, phone = ${b.phone}, address = ${b.address}, city = ${b.city}, state = ${b.state}, pincode = ${b.pincode} where id = ${c.get("user")!.id}`;
  return c.json({ ok: true });
});

route("get", "/account/orders", "user", async (c) =>
  c.json(await c.get("sql")`
    select b.id, b.number, b.bill_date, b.status, b.payment_status, b.payment_mode, b.payment_ref, b.total_paise, (select count(*)::int from bill_items i where i.bill_id = b.id and i.product_id is not null) as items,
      (select string_agg(i.name, ', ' order by i.id) from bill_items i where i.bill_id = b.id and i.product_id is not null) as names
    from bills b where b.user_id = ${c.get("user")!.id} order by b.id desc limit 100`));

route("get", "/account/orders/:id", "user", async (c) => {
  const sql = c.get("sql"), id = idParam(c);
  const [b] = await sql`
    select id, number, kind, bill_date, status, payment_status, payment_mode, payment_ref, tax_paise, total_paise, customer_name, customer_type, gstin, seller_gstin, phone, email, address, city, state, pincode, channel, courier, tracking
    from bills where id = ${id} and user_id = ${c.get("user")!.id}`; // the owner check
  if (!b) fail(404, "We couldn't find that order.");
  const items = await sql`select i.name, i.sku, i.hsn, i.qty, i.unit_price_paise, i.gst_rate, i.total_paise, i.tax_paise, i.product_id, p.slug, exists (select 1 from reviews r where r.product_id = i.product_id and r.user_id = ${c.get("user")!.id}) as reviewed
    from bill_items i left join products p on p.id = i.product_id and p.published and not p.archived where i.bill_id = ${id} order by i.id`;
  const events = await sql`select what, note, created_at from bill_events where bill_id = ${id} order by id`;
  // Where to send the money. Only the person who owes it sees this.
  let pay_to = null;
  if (b.payment_status === "unpaid" && !["cancelled", "refunded"].includes(b.status)) {
    const [s] = await sql`select upi_id, upi_name, bank_holder, bank_name, bank_account, bank_ifsc, company_name from settings`;
    if (b.payment_mode === "upi" && s!.upi_id) pay_to = { upi_id: s!.upi_id, upi_name: s!.upi_name || s!.company_name };
    if (b.payment_mode === "bank_transfer" && s!.bank_account) pay_to = { bank_holder: s!.bank_holder, bank_name: s!.bank_name, bank_account: s!.bank_account, bank_ifsc: s!.bank_ifsc };
  }
  return c.json({ ...b, items, events, pay_to });
});

route("post", "/account/orders", "user", async (c) => {
  // The browser sends only ids and quantities. Prices always come from the database.
  const b = await body(c, z.strictObject({
    items: z.array(z.strictObject({ product_id: z.number().int().positive(), qty: z.number().int().min(1).max(50) })).min(1).max(50),
    name: f.req(120), phone: f.phone, address: f.req(300), city: f.req(80), state: z.enum(STATE_NAMES, "Choose your state"), pincode: f.pincode, gstin: f.gstin.default(""),
    payment_mode: MODE,
  }));
  const sql = c.get("sql"), me = c.get("user")!;
  await limit(sql, `order:${me.id}`, 20, 3600);
  const order = await sql.begin(async (tx) => {
    const lines = await linesFor(tx, b.items, true);
    const [s] = await tx`select delivery_paise, free_delivery_over_paise, state, ship_to, gstin from settings`;
    if (s!.ship_to === "state" && b.state !== s!.state) fail(400, `We deliver only within ${s!.state} for now.`);
    if (!s!.gstin) b.gstin = ""; // without our own GSTIN there is no GST invoice to put a customer's number on
    if (lines.reduce((a, l) => a + l.unit_price_paise * l.qty, 0) < s!.free_delivery_over_paise && s!.delivery_paise > 0) lines.push(delivery(s!.delivery_paise));
    await allowMode(c, tx, b.payment_mode, lines.reduce((a, l) => a + l.unit_price_paise * l.qty, 0));
    return createBill(tx, "invoice", {
      origin: "online", user_id: me.id, enquiry_id: null, channel: "ecommerce", customer_type: b.gstin ? "b2b" : "b2c", customer_name: b.name, phone: b.phone, email: me.email, gstin: b.gstin,
      address: b.address, city: b.city, state: b.state, pincode: b.pincode, payment_mode: b.payment_mode, payment_status: "unpaid", remarks: "", created_by: null,
    }, lines, "placed");
  });
  const link = `${c.env.APP_URL}/account/orders/${order.id}`;
  mail(c, me.email, `Order ${order.number} received`, `Hello ${b.name},\n\nThank you. We have your order ${order.number} for ${rupees(order.total_paise)}.\nPayment: ${label(b.payment_mode)}\n\nSee it, pay for it or track it here:\n${link}`);
  await mailShop(c, `New order ${order.number}, ${rupees(order.total_paise)}`, `${b.name}, ${b.phone}, ${b.city}\nPayment: ${label(b.payment_mode)}\n\n${c.env.APP_URL}/admin/bills/${order.id}`);
  return c.json(order, 201);
});

route("post", "/account/orders/:id/cancel", "user", async (c) => {
  const id = idParam(c);
  await c.get("sql").begin(async (tx) => {
    // Someone who has told us they sent the money needs a person to return it, so that can't be done here.
    const [b] = await tx`update bills set status = 'cancelled' where id = ${id} and user_id = ${c.get("user")!.id} and status = 'placed' and payment_status = 'unpaid' and payment_ref = '' returning number`;
    if (!b) fail(409, "This order can't be cancelled online any more. Open a support ticket and we'll help.");
    await returnStock(tx, id, b.number, null);
    await event(tx, id, "cancelled", "Cancelled by the customer", c.get("user")!.id);
  });
  return c.json({ ok: true });
});

/** The customer tells us the reference of a UPI or bank payment. It never marks the order as paid: an admin checks the money first. */
route("post", "/account/orders/:id/reference", "user", async (c) => {
  const id = idParam(c), sql = c.get("sql"), b = await body(c, z.strictObject({ reference: z.string().trim().regex(/^[A-Za-z0-9/-]{6,40}$/, "Enter the UTR or reference number from your bank or UPI app") }));
  await limit(sql, `reference:${c.get("user")!.id}`, 20, 3600);
  const number = await sql.begin(async (tx) => {
    const [o] = await tx`update bills set payment_ref = ${b.reference}, payment_ref_at = now() where id = ${id} and user_id = ${c.get("user")!.id} and kind = 'invoice' and payment_status = 'unpaid' and status not in ('cancelled','refunded') and payment_mode in ('upi','bank_transfer') returning number, total_paise`;
    if (!o) fail(409, "This order isn't waiting for a transfer.");
    await event(tx, id, "payment sent", `Reference ${b.reference}`, c.get("user")!.id);
    return o;
  });
  await mailShop(c, `Check a payment for ${number.number}`, `The customer says they sent ${rupees(number.total_paise)}.\nReference: ${b.reference}\n\nLook for it in your bank or UPI app, then mark the order as paid:\n${c.env.APP_URL}/admin/bills/${id}`);
  return c.json({ ok: true });
});

/** Another way to pay, for an order that isn't paid yet. */
route("post", "/account/orders/:id/mode", "user", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject({ payment_mode: MODE }));
  await c.get("sql").begin(async (tx) => {
    const [o] = await tx`select total_paise from bills where id = ${id} and user_id = ${c.get("user")!.id} and status = 'placed' and payment_status = 'unpaid' and payment_ref = '' for update`;
    if (!o) fail(409, "The way to pay can't be changed now. Open a support ticket and we'll help.");
    await allowMode(c, tx, b.payment_mode, o.total_paise);
    await tx`update bills set payment_mode = ${b.payment_mode} where id = ${id}`;
    await event(tx, id, "payment method", label(b.payment_mode), c.get("user")!.id);
  });
  return c.json({ ok: true });
});

route("post", "/account/orders/:id/pay", "user", async (c) => {
  const sql = c.get("sql"), id = idParam(c), k = await razorpayKeys(c);
  const [s] = await sql`select online_on from settings`;
  if (!k || !s!.online_on) fail(503, "Online payment isn't available yet. Choose another way to pay.");
  const [b] = await sql`select id, number, total_paise, razorpay_order_id from bills where id = ${id} and user_id = ${c.get("user")!.id} and kind = 'invoice' and status not in ('cancelled','refunded') and payment_status = 'unpaid' and payment_mode = 'razorpay'`;
  if (!b) fail(409, "This order doesn't need a payment.");
  let orderId = b.razorpay_order_id as string | null;
  if (!orderId) {
    const r = await razorpay(k, "POST", "/orders", { amount: b.total_paise, currency: "INR", receipt: b.number });
    const made = z.object({ id: z.string() }).safeParse(r.json).data?.id;
    if (!r.ok || !made) { console.error("Razorpay order failed", r.status); fail(502, "The payment service didn't respond. Your order is saved, so try paying again in a minute."); }
    // Two taps at once must end up with the same payment, or the shopper could pay twice.
    const [now] = await sql`update bills set razorpay_order_id = coalesce(razorpay_order_id, ${made}) where id = ${id} returning razorpay_order_id`;
    orderId = now!.razorpay_order_id as string;
  }
  return c.json({ key: k.key, order_id: orderId, amount: b.total_paise, number: b.number });
});

const thank = (c: Ctx, p: Awaited<ReturnType<typeof markPaid>>) => { if (p) mail(c, p.email, `Payment received for ${p.number}`, `We've received ${rupees(p.total_paise)} for order ${p.number}. Thank you.\n\n${c.env.APP_URL}/account/orders/${p.id}`); };

// The payment window hands the browser a signed receipt. We check the signature, then ask Razorpay itself whether the money was taken,
// so the order shows as paid straight away even if the webhook is slow.
route("post", "/account/orders/:id/verify", "user", async (c) => {
  const sql = c.get("sql"), id = idParam(c), k = await razorpayKeys(c);
  const b = await body(c, z.strictObject({ razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]{1,40}$/, "isn't a payment"), razorpay_order_id: f.req(60), razorpay_signature: f.req(200) }));
  if (!k) fail(503, "Online payment isn't available yet.");
  await limit(sql, `verify:${c.get("user")!.id}`, 30, 3600);
  const [o] = await sql`select id from bills where id = ${id} and user_id = ${c.get("user")!.id} and razorpay_order_id = ${b.razorpay_order_id}`;
  if (!o) fail(404, "We couldn't find that order.");
  if (!hmacMatches(k.secret, `${b.razorpay_order_id}|${b.razorpay_payment_id}`, b.razorpay_signature)) fail(400, "We couldn't confirm that payment."); // not 401, which would sign the shopper out
  // Not captured yet, or Razorpay didn't answer: the webhook will finish the job.
  const pay = await capturedPayment(k, b.razorpay_payment_id, b.razorpay_order_id);
  if (pay) thank(c, await sql.begin((tx) => markPaid(tx, pay)));
  const [now] = await sql`select payment_status from bills where id = ${id}`;
  return c.json({ paid: now!.payment_status === "paid" });
});

// Only a message signed with our webhook secret can mark an order as paid.
route("post", "/webhooks/razorpay", "public", async (c) => {
  const { razorpay_webhook_secret: secret } = await secrets(c, "razorpay_webhook_secret");
  if (!secret) fail(503, "Webhook isn't set up.");
  const raw = await c.req.text();
  if (raw.length > 200_000 || !hmacMatches(secret, raw, c.req.header("x-razorpay-signature") ?? "")) fail(401, "Bad signature.");
  let data: unknown;
  try { data = JSON.parse(raw); } catch { fail(400, "Bad payload."); }
  const event = z.object({ event: z.string(), payload: z.object({ payment: z.object({ entity: z.object({ id: z.string(), order_id: z.string().nullable(), amount: z.number(), currency: z.string() }) }).optional() }) }).safeParse(data);
  if (!event.success || event.data.event !== "payment.captured" || !event.data.payload.payment) return c.json({ ok: true });
  const pay = event.data.payload.payment.entity;
  thank(c, await c.get("sql").begin((tx) => markPaid(tx, pay)));
  return c.json({ ok: true });
});

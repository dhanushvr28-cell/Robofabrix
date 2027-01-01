import { z } from "zod";
import { event } from "../billing.ts";
import { audit, body, f, fail, idParam, like, query, route, type Tx } from "../core.ts";
import { mail } from "../mail.ts";

/** How long a stock count or price check stays fresh. */
const FRESH = 30;
const fresh = (tx: Tx, kind: string) => tx`exists (select 1 from checks k where k.product_id = p.id and k.kind = ${kind} and k.status in ('ok','approved') and k.created_at > now() - make_interval(days => ${FRESH}))`;

route("get", "/tech/summary", "tech", async (c) => {
  const sql = c.get("sql") as unknown as Tx, me = c.get("user")!;
  const [p] = await sql`select count(*) filter (where not p.quote_only and p.stock = 0)::int as out, count(*) filter (where not p.quote_only and p.stock > 0 and p.stock <= p.low_stock_at)::int as low,
      count(*) filter (where not p.quote_only and not ${fresh(sql, "stock")})::int as uncounted, count(*) filter (where not p.quote_only and not ${fresh(sql, "price")})::int as unpriced, count(*)::int as all from products p where not p.archived`;
  const [o] = await sql`select count(*) filter (where status = 'confirmed')::int as pack, count(*) filter (where status = 'packed')::int as ship, count(*) filter (where status = 'shipped')::int as deliver from bills where kind = 'invoice'`;
  const [t] = await sql`select count(*) filter (where status = 'open')::int as tickets, count(*) filter (where kind = 'repair' and technician_id = ${me.id} and status not in ('resolved','closed') and repair_status not in ('requested','declined','returned'))::int as repairs from tickets`;
  const [r] = await sql`select count(*) filter (where status = 'pending')::int as pending, count(*) filter (where status = 'rejected' and decided_at > now() - interval '7 days')::int as rejected from checks where created_by = ${me.id}`;
  return c.json({ ...p, ...o, ...t, ...r });
});

route("get", "/tech/products", "tech", async (c) => {
  const sql = c.get("sql") as unknown as Tx, size = 30, q = query(c, z.strictObject({ search: f.text(80).default(""), show: z.enum(["", "low", "out", "uncounted", "unpriced"]).default(""), page: f.page }));
  const show = { "": sql``, low: sql`and not p.quote_only and p.stock > 0 and p.stock <= p.low_stock_at`, out: sql`and not p.quote_only and p.stock = 0`, uncounted: sql`and not p.quote_only and not ${fresh(sql, "stock")}`, unpriced: sql`and not p.quote_only and not ${fresh(sql, "price")}` }[q.show];
  const where = sql`not p.archived ${show} ${q.search ? sql`and (p.name ilike ${like(q.search)} or p.sku ilike ${like(q.search)})` : sql``}`, last = (k: string) => sql`(select json_build_object('at', k.created_at, 'found', k.found, 'by', u.name) from checks k left join users u on u.id = k.created_by where k.product_id = p.id and k.kind = ${k} and k.status <> 'withdrawn' order by k.id desc limit 1)`;
  const [t] = await sql`select count(*)::int as n from products p where ${where}`;
  const items = await sql`select p.id, p.slug, p.sku, p.name, p.image_key, p.model, p.price_paise, p.stock, p.low_stock_at, p.quote_only, p.published, ${last("stock")} as counted, ${last("price")} as priced, (select coalesce(json_agg(k.kind), '[]') from checks k where k.product_id = p.id and k.status = 'pending') as pending
    from products p where ${where} order by (p.stock > 0), p.name, p.id limit ${size} offset ${(q.page - 1) * size}`;
  return c.json({ items, page: q.page, pages: Math.max(1, Math.ceil(t!.n / size)) });
});

// A technician writes down what they found. A difference becomes a request, and only an admin's approval changes the shop.
route("post", "/tech/checks", "tech", async (c) => {
  const b = await body(c, z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("stock"), product_id: z.number().int().positive(), found: z.number().int().min(0).max(1_000_000), note: f.text(300).default("") }),
    z.strictObject({ kind: z.literal("price"), product_id: z.number().int().positive(), found: f.paise.min(1, "Enter the market price"), proposed: f.paise.min(1, "Enter a price"), source: f.req(200), note: f.text(300).default("") }),
    z.strictObject({ kind: z.literal("restock"), product_id: z.number().int().positive(), found: z.number().int().min(1).max(100000), note: f.text(300).default("") }),
  ]));
  const r = await c.get("sql").begin(async (tx) => {
    const [p] = await tx`select name, stock, price_paise, quote_only from products where id = ${b.product_id} and not archived for update`;
    if (!p) fail(404, "That product no longer exists.");
    if (p.quote_only && b.kind !== "price") fail(409, "This part is made to order, so it has no stock.");
    const [busy] = await tx`select 1 from checks where product_id = ${b.product_id} and kind = ${b.kind} and status = 'pending'`;
    if (busy) fail(409, "A request for this is already waiting for an admin.");
    const was = b.kind === "price" ? p.price_paise : p.stock, proposed = b.kind === "price" ? b.proposed : b.found, same = b.kind !== "restock" && proposed === was;
    if (!same && b.kind === "stock" && !b.note) fail(400, "The count is different from the system. Say why, or what you checked.");
    const [k] = await tx`insert into checks (product_id, kind, was, found, proposed, source, note, status, created_by) values (${b.product_id}, ${b.kind}, ${was}, ${b.found}, ${proposed}, ${b.kind === "price" ? b.source : ""}, ${b.note}, ${same ? "ok" : "pending"}, ${c.get("user")!.id}) returning id, status`;
    const money = b.kind === "price";
    await audit(c, tx, { stock: "counted", price: "checked the price of", restock: "asked to restock" }[b.kind], "product", b.product_id, { name: p.name, ...(money ? { shop_price_paise: was, market_price_paise: b.found, suggested_price_paise: proposed, source: b.source } : { system: was, [b.kind === "stock" ? "counted" : "needed"]: b.found }), note: b.note || undefined, result: same ? "matches" : "sent for approval" });
    return k!;
  });
  return c.json(r, 201);
});

const pick = (sql: Tx, where: ReturnType<Tx>) => sql`select k.id, k.kind, k.was, k.found, k.proposed, k.source, k.note, k.status, k.created_at, k.decided_at, k.decision_note, p.id as product_id, p.name, p.sku, p.stock, p.price_paise, p.cost_paise, u.name as by, d.name as decided_by from checks k join products p on p.id = k.product_id left join users u on u.id = k.created_by left join users d on d.id = k.decided_by where ${where} order by (k.status = 'pending') desc, k.id desc limit 200`;
route("get", "/tech/checks", "tech", async (c) => { const sql = c.get("sql") as unknown as Tx; return c.json((await pick(sql, sql`k.created_by = ${c.get("user")!.id}`)).map(({ cost_paise: _, ...k }) => k)); });
route("post", "/tech/checks/:id/withdraw", "tech", async (c) => {
  const [k] = await c.get("sql")`update checks set status = 'withdrawn' where id = ${idParam(c)} and created_by = ${c.get("user")!.id} and status = 'pending' returning id`;
  if (!k) fail(409, "That request has already been decided.");
  await audit(c, c.get("sql"), "withdrew", "request", k.id);
  return c.json({ ok: true });
});

route("get", "/admin/checks", "admin", async (c) => { const sql = c.get("sql") as unknown as Tx; return c.json(await pick(sql, sql`true`)); });
route("post", "/admin/checks/:id/decide", "admin", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject({ approve: z.boolean(), note: f.text(300).default("") })), me = c.get("user")!;
  await c.get("sql").begin(async (tx) => {
    const [k] = await tx`update checks set status = ${b.approve ? "approved" : "rejected"}, decided_by = ${me.id}, decided_at = now(), decision_note = ${b.note} where id = ${id} and status = 'pending' returning *`;
    if (!k) fail(409, "This request has already been decided.");
    if (!b.approve && !b.note) fail(400, "Say why, so the technician knows what to do next.");
    const [p] = await tx`select name, stock, price_paise, mrp_paise, cost_paise, archived from products where id = ${k.product_id} for update`, [who] = await tx`select name from users where id = ${k.created_by}`;
    if (b.approve && p!.archived) fail(409, "That product has been removed.");
    if (b.approve && k.kind === "stock") {
      // Parts sold since the count are already taken off, so apply the difference and not the count itself.
      const delta = k.found - k.was, left = p!.stock + delta;
      if (left < 0) fail(409, `${p!.name} has sold since this count. Ask for a new count.`);
      await tx`update products set stock = ${left} where id = ${k.product_id}`;
      await tx`insert into stock_movements (product_id, kind, qty, unit_cost_paise, note, created_by) values (${k.product_id}, 'adjustment', ${delta}, ${p!.cost_paise}, ${`Counted by ${who?.name ?? "a technician"}. ${k.note}`.trim()}, ${me.id})`;
    }
    if (b.approve && k.kind === "price") await tx`update products set price_paise = ${k.proposed}, mrp_paise = case when mrp_paise <= ${k.proposed} then null else mrp_paise end where id = ${k.product_id}`;
    await audit(c, tx, b.approve ? "approved" : "turned down", "request", id, { product: p!.name, kind: k.kind, ...(k.kind === "price" ? { old_price_paise: p!.price_paise, new_price_paise: k.proposed } : { system: k.was, [k.kind === "stock" ? "counted" : "needed"]: k.found }), asked_by: who?.name, note: b.note || undefined });
  });
  return c.json({ ok: true });
});

// ---- packing and delivery ----
const NEXT = { packed: "confirmed", shipped: "packed", delivered: "shipped" } as const;
const CASH = ["cod", "cash", ""];
route("get", "/tech/orders", "tech", async (c) => {
  const q = query(c, z.strictObject({ stage: z.enum(["confirmed", "packed", "shipped", "delivered"]).default("confirmed") }));
  return c.json(await c.get("sql")`select b.id, b.number, b.bill_date, b.origin, b.status, b.customer_name, b.phone, b.address, b.city, b.state, b.pincode, b.payment_mode, b.payment_status, b.total_paise, b.courier, b.tracking,
      (select json_agg(json_build_object('name', i.name, 'sku', i.sku, 'qty', i.qty) order by i.id) from bill_items i where i.bill_id = b.id and i.category <> 'Delivery') as items
    from bills b where b.kind = 'invoice' and b.status = ${q.stage} order by ${q.stage === "delivered" ? c.get("sql")`b.id desc` : c.get("sql")`b.id`} limit ${q.stage === "delivered" ? 50 : 300}`);
});
route("post", "/tech/orders/:id/step", "tech", async (c) => {
  const id = idParam(c), me = c.get("user")!, b = await body(c, z.strictObject({ to: z.enum(["packed", "shipped", "delivered"]), courier: f.text(80).default(""), tracking: f.text(80).default(""), cash_collected: z.boolean().default(false) }));
  const o = await c.get("sql").begin(async (tx) => {
    const [o] = await tx`select number, status, payment_mode, payment_status, total_paise, email, user_id from bills where id = ${id} and kind = 'invoice' for update`;
    if (!o) fail(404, "That order no longer exists.");
    if (o.status !== NEXT[b.to]) fail(409, `This order is already ${o.status}. Reload the list.`);
    const owes = o.payment_status === "unpaid", cash = CASH.includes(o.payment_mode);
    if (owes && !cash && b.to === "shipped") fail(409, "This order isn't paid yet. Ask an admin to check the payment before it leaves.");
    if (owes && cash && b.to === "delivered" && !b.cash_collected) fail(400, `Collect Rs. ${o.total_paise / 100} and tick the box first.`);
    if (b.to === "shipped" && !b.courier) fail(400, "Enter the courier, or “Own delivery”.");
    await tx`update bills set status = ${b.to}, courier = case when ${b.to} = 'shipped' then ${b.courier} else courier end, tracking = case when ${b.to} = 'shipped' then ${b.tracking} else tracking end where id = ${id}`;
    const sent = [b.courier, b.tracking].filter(Boolean).join(", "), took = owes && cash && b.to === "delivered";
    await event(tx, id, b.to, b.to === "shipped" ? sent : "", me.id);
    if (took) { await tx`update bills set payment_status = 'paid', paid_at = now(), payment_mode = case when payment_mode = '' then 'cash' else payment_mode end where id = ${id}`; await event(tx, id, "paid", "Cash collected on delivery", me.id); }
    await audit(c, tx, b.to, "order", id, { number: o.number, ...(b.to === "shipped" ? { courier: sent } : {}), ...(took ? { cash_collected_paise: o.total_paise } : {}) });
    return { ...o, sent } as unknown as { number: string; email: string; user_id: number | null; sent: string };
  });
  if (o.user_id && b.to !== "packed") mail(c, o.email, `Order ${o.number} is ${b.to}`, `Your order ${o.number} is now ${b.to}.${b.to === "shipped" ? ` Sent with ${o.sent}.` : ""}\n\n${c.env.APP_URL}/account/orders/${id}`);
  return c.json({ ok: true });
});

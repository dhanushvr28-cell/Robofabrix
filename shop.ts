import { z } from "zod";
import { body, f, fail, ip, like, limit, nextNumber, query, route } from "../core.ts";

route("get", "/config", "public", async (c) => {
  const [s] = await c.get("sql")`select company_name, email, phone, address, gstin, delivery_paise, free_delivery_over_paise from settings`;
  return c.json({ ...s, card_payments: !!(c.env.RAZORPAY_KEY_ID && c.env.RAZORPAY_KEY_SECRET), password_reset: !!c.env.RESEND_API_KEY });
});

route("get", "/shop/categories", "public", async (c) => {
  return c.json(await c.get("sql")`
    select c.name, c.slug, c.art, count(p.id)::int as products from categories c
    join products p on p.category_id = c.id and p.published and not p.archived group by c.id order by c.name`);
});

// Purchase cost and exact stock are never sent to shoppers.
route("get", "/shop/products", "public", async (c) => {
  const sql = c.get("sql");
  const q = query(c, z.strictObject({
    search: f.text(80).default(""), category: f.text(80).default(""), sort: z.enum(["name", "low", "high", "new"]).default("name"),
    in_stock: z.enum(["", "1"]).default(""), page: f.page, ids: z.string().regex(/^(\d{1,12}(,\d{1,12}){0,49})?$/).default(""),
  }));
  const size = q.ids ? 50 : 24;
  const order = { name: sql`p.name`, low: sql`p.price_paise, p.name`, high: sql`p.price_paise desc, p.name`, new: sql`p.id desc` }[q.sort];
  const where = sql`p.published and not p.archived
    ${q.search ? sql`and (p.name ilike ${like(q.search)} or p.sku ilike ${like(q.search)} or c.name ilike ${like(q.search)} or p.description ilike ${like(q.search)})` : sql``}
    ${q.category ? sql`and c.slug = ${q.category}` : sql``}
    ${q.in_stock ? sql`and p.stock > 0 and not p.quote_only` : sql``}
    ${q.ids ? sql`and p.id in ${sql(q.ids.split(",").map(Number))}` : sql``}`;
  const [{ total }] = (await sql`select count(*)::int as total from products p join categories c on c.id = p.category_id where ${where}`) as unknown as [{ total: number }];
  const items = await sql`
    select p.id, p.slug, p.sku, p.name, p.price_paise, p.quote_only, p.image_key, p.model, c.name as category, c.slug as category_slug, c.art,
      case when p.quote_only then 'quote' when p.stock = 0 then 'out' when p.stock <= p.low_stock_at then 'low' else 'in' end as availability,
      least(p.stock, 50) as max_qty
    from products p join categories c on c.id = p.category_id where ${where}
    order by ${order} limit ${size} offset ${(q.page - 1) * size}`;
  return c.json({ items, total, page: q.page, pages: Math.max(1, Math.ceil(total / size)) });
});

route("get", "/shop/products/:slug", "public", async (c) => {
  const [p] = await c.get("sql")`
    select p.id, p.slug, p.sku, p.name, p.price_paise, p.gst_rate, p.hsn, p.description, p.specs, p.quote_only, p.image_key, p.model, c.name as category, c.slug as category_slug, c.art,
      case when p.quote_only then 'quote' when p.stock = 0 then 'out' when p.stock <= p.low_stock_at then 'low' else 'in' end as availability,
      least(p.stock, 50) as max_qty
    from products p join categories c on c.id = p.category_id where p.slug = ${c.req.param("slug")!} and p.published and not p.archived`;
  if (!p) fail(404, "This product isn't in the catalogue.");
  return c.json(p);
});

route("post", "/shop/enquiries", "public", async (c) => {
  const b = await body(c, z.strictObject({
    name: f.req(120), phone: f.phone, email: f.email, city: f.text(80).default(""), channel: z.enum(["ecommerce", "academic"]), message: f.req(2000),
  }));
  const sql = c.get("sql");
  await limit(sql, `enquiry:${ip(c)}`, 8, 3600);
  const code = await sql.begin(async (tx) => {
    const code = await nextNumber(tx, "enquiry");
    await tx`insert into enquiries (code, user_id, customer_name, phone, email, city, channel, source, message)
      values (${code}, ${c.get("user")?.id ?? null}, ${b.name}, ${b.phone}, ${b.email}, ${b.city}, ${b.channel}, 'website', ${b.message})`;
    return code;
  });
  return c.json({ code }, 201);
});

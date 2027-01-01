import { z } from "zod";
import { COMPANY } from "../../shared/company.ts";
import { body, f, fail, ip, like, limit, nextNumber, query, route } from "../core.ts";
import { mailShop } from "../mail.ts";
import { filled } from "../vault.ts";

route("get", "/config", "public", async (c) => {
  const [s] = await c.get("sql")`select company_name, email, phone, address, gstin, state, ship_to, delivery_paise, free_delivery_over_paise, cod_on, cod_limit_paise, upi_on, bank_on, online_on, info from settings`, has = await filled(c);
  const { online_on, info, ...rest } = s!;
  return c.json({ ...rest, info: { ...COMPANY, ...info }, card_payments: online_on && has.razorpay, password_reset: has.mail });
});

route("get", "/sitemap.xml", "public", async (c) => {
  const rows = await c.get("sql")`select slug from products where published and not archived order by id`, at = c.env.APP_URL;
  const urls = ["", "/shop", "/about", "/support", "/contact", "/policies/delivery", "/policies/returns", "/policies/privacy", "/policies/terms", ...rows.map((r) => `/shop/${r.slug}`)];
  return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${at}${u}</loc></url>`).join("")}</urlset>`, 200, { "Content-Type": "application/xml" });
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
    search: f.text(80).default(""), category: f.text(80).default(""), sort: z.enum(["name", "low", "high", "new", "best"]).default("name"),
    in_stock: z.enum(["", "1"]).default(""), page: f.page, ids: z.string().regex(/^(\d{1,12}(,\d{1,12}){0,49})?$/).default(""),
  }));
  const size = q.ids ? 50 : 24;
  const order = { name: sql`p.name`, low: sql`p.price_paise, p.name`, high: sql`p.price_paise desc, p.name`, new: sql`p.id desc`, best: sql`(p.stock = 0), (select coalesce(sum(i.qty), 0) from bill_items i join bills b on b.id = i.bill_id where i.product_id = p.id and b.kind = 'invoice' and b.status not in ('cancelled', 'refunded')) desc, p.name` }[q.sort];
  const where = sql`p.published and not p.archived
    ${q.search ? sql`and (p.name ilike ${like(q.search)} or p.sku ilike ${like(q.search)} or c.name ilike ${like(q.search)} or p.description ilike ${like(q.search)})` : sql``}
    ${q.category ? sql`and c.slug = ${q.category}` : sql``}
    ${q.in_stock ? sql`and p.stock > 0 and not p.quote_only` : sql``}
    ${q.ids ? sql`and p.id in ${sql(q.ids.split(",").map(Number))}` : sql``}`;
  const [{ total }] = (await sql`select count(*)::int as total from products p join categories c on c.id = p.category_id where ${where}`) as unknown as [{ total: number }];
  const items = await sql`
    select p.id, p.slug, p.sku, p.name, p.price_paise, p.mrp_paise, p.quote_only, p.image_key, p.model, c.name as category, c.slug as category_slug, c.art,
      case when p.quote_only then 'quote' when p.stock = 0 then 'out' when p.stock <= p.low_stock_at then 'low' else 'in' end as availability,
      least(p.stock, 50) as max_qty,
      (select round(avg(stars), 1)::float8 from reviews r where r.product_id = p.id and not r.hidden) as stars, (select count(*)::int from reviews r where r.product_id = p.id and not r.hidden) as reviews
    from products p join categories c on c.id = p.category_id where ${where}
    order by ${order} limit ${size} offset ${(q.page - 1) * size}`;
  return c.json({ items, total, page: q.page, pages: Math.max(1, Math.ceil(total / size)) });
});

route("get", "/shop/products/:slug", "public", async (c) => {
  const [p] = await c.get("sql")`
    select p.id, p.slug, p.sku, p.name, p.price_paise, p.mrp_paise, p.gst_rate, p.hsn, p.description, p.specs, p.quote_only, p.image_key, p.model, c.name as category, c.slug as category_slug, c.art,
      case when p.quote_only then 'quote' when p.stock = 0 then 'out' when p.stock <= p.low_stock_at then 'low' else 'in' end as availability,
      least(p.stock, 50) as max_qty,
      (select round(avg(stars), 1)::float8 from reviews r where r.product_id = p.id and not r.hidden) as stars, (select count(*)::int from reviews r where r.product_id = p.id and not r.hidden) as reviews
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
  await mailShop(c, `New enquiry ${code}`, `${b.name} (${b.phone}, ${b.email}) wrote:\n\n${b.message}\n\n${c.env.APP_URL}/admin/enquiries`);
  return c.json({ code }, 201);
});

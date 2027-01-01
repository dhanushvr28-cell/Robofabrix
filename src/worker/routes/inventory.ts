import { z } from "zod";
import { MODELS, MOVEMENTS, type ModelKind } from "../../shared/constants.ts";
import { audit, body, f, fail, idParam, like, query, route, type Tx } from "../core.ts";

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "item";

async function categoryId(tx: Tx, name: string) {
  const [found] = await tx`select id from categories where lower(name) = ${name.toLowerCase()}`;
  if (found) return found.id as number;
  const [n] = await tx`insert into categories (name, slug) values (${name}, ${slugify(name)}) on conflict (slug) do update set slug = excluded.slug returning id`;
  return n!.id as number;
}

const product = {
  name: f.req(200), sku: f.req(60), category: f.req(80), hsn: z.string().trim().regex(/^(\d{4,8})?$/, "Use 4 to 8 digits"), description: f.text(4000),
  specs: z.array(z.tuple([f.req(60), f.req(200)])).max(40),
  price_paise: f.paise, mrp_paise: f.paise.nullable(), cost_paise: f.paise.nullable(), gst_rate: z.number().min(0).max(40), low_stock_at: z.number().int().min(0).max(100000),
  quote_only: z.boolean(), published: z.boolean(), model: z.enum(["", ...(Object.keys(MODELS) as ModelKind[])]),
};
const NewProduct = z.strictObject({
  ...product, hsn: product.hsn.default(""), description: product.description.default(""), specs: product.specs.default([]), cost_paise: product.cost_paise.default(null), mrp_paise: product.mrp_paise.default(null),
  gst_rate: product.gst_rate.default(18), low_stock_at: product.low_stock_at.default(10), quote_only: z.boolean().default(false), published: z.boolean().default(true), model: product.model.default(""),
  stock: z.number().int().min(0).max(1_000_000).default(0),
});

async function insertProduct(tx: Tx, p: z.infer<typeof NewProduct>, userId: number) {
  const cat = await categoryId(tx, p.category);
  let slug = slugify(p.name);
  const [clash] = await tx`select 1 from products where slug = ${slug}`;
  if (clash) slug = `${slug}-${slugify(p.sku)}`;
  const [r] = await tx`insert into products (sku, slug, name, category_id, hsn, description, specs, price_paise, mrp_paise, cost_paise, gst_rate, stock, low_stock_at, quote_only, published, model)
    values (${p.sku}, ${slug}, ${p.name}, ${cat}, ${p.hsn}, ${p.description}, ${tx.json(p.specs)}, ${p.price_paise}, ${p.mrp_paise}, ${p.cost_paise}, ${p.gst_rate}, ${p.stock}, ${p.low_stock_at}, ${p.quote_only}, ${p.published}, ${p.model}) returning id`;
  if (p.stock > 0) await tx`insert into stock_movements (product_id, kind, qty, unit_cost_paise, note, created_by) values (${r!.id}, 'opening', ${p.stock}, ${p.cost_paise}, 'Opening stock', ${userId})`;
  return r!.id as number;
}

route("get", "/admin/inventory/summary", "inventory", async (c) => {
  const [s] = await c.get("sql")`
    select count(*)::int as skus, coalesce(sum(stock),0)::bigint as units, coalesce(sum(stock * coalesce(cost_paise,0)),0)::bigint as value_paise,
      count(*) filter (where not quote_only and stock > 0 and stock <= low_stock_at)::int as low, count(*) filter (where not quote_only and stock = 0)::int as out,
      count(*) filter (where cost_paise is null and not quote_only)::int as no_cost, count(*) filter (where quote_only)::int as quote_only
    from products where not archived`;
  return c.json(s);
});

route("get", "/admin/categories", "staff", async (c) => c.json(await c.get("sql")`select id, name, slug from categories order by name`));

route("get", "/admin/products", "inventory", async (c) => {
  const sql = c.get("sql");
  const q = query(c, z.strictObject({ search: f.text(80).default(""), category: f.text(80).default(""), show: z.enum(["", "low", "out", "quote", "no_cost", "hidden"]).default(""), page: f.page, size: f.size }));
  const show = { "": sql``, low: sql`and not p.quote_only and p.stock > 0 and p.stock <= p.low_stock_at`, out: sql`and not p.quote_only and p.stock = 0`, quote: sql`and p.quote_only`, no_cost: sql`and p.cost_paise is null and not p.quote_only`, hidden: sql`and not p.published` }[q.show];
  const where = sql`not p.archived ${show}
    ${q.search ? sql`and (p.name ilike ${like(q.search)} or p.sku ilike ${like(q.search)} or p.hsn ilike ${like(q.search)} or c.name ilike ${like(q.search)} or p.description ilike ${like(q.search)})` : sql``}
    ${q.category ? sql`and c.slug = ${q.category}` : sql``}`;
  const [t] = await sql`select count(*)::int as total from products p join categories c on c.id = p.category_id where ${where}`;
  const items = await sql`select p.id, p.sku, p.slug, p.name, c.name as category, c.art, p.hsn, p.description, p.specs, p.price_paise, p.mrp_paise, p.cost_paise, p.gst_rate, p.stock, p.low_stock_at, p.quote_only, p.published, p.image_key, p.model
    from products p join categories c on c.id = p.category_id where ${where} order by p.name, p.id limit ${q.size} offset ${(q.page - 1) * q.size}`;
  return c.json({ items, total: t!.total, page: q.page, pages: Math.max(1, Math.ceil(t!.total / q.size)) });
});

// Small list for pickers in bills. No cost price.
route("get", "/admin/products/pick", "staff", async (c) => {
  const q = query(c, z.strictObject({ search: f.text(80).default("") }));
  return c.json(await c.get("sql")`select id, sku, name, price_paise, stock, quote_only from products where not archived and (name ilike ${like(q.search)} or sku ilike ${like(q.search)}) order by name limit 20`);
});

route("post", "/admin/products", "inventory", async (c) => {
  const b = await body(c, NewProduct);
  const id = await c.get("sql").begin(async (tx) => {
    const id = await insertProduct(tx, b, c.get("user")!.id);
    await audit(c, tx, "added", "product", id, { name: b.name });
    return id;
  });
  return c.json({ id }, 201);
});

route("post", "/admin/products/import", "inventory", async (c) => {
  const b = await body(c, z.strictObject({ rows: z.array(NewProduct).min(1).max(500) }));
  const result = await c.get("sql").begin(async (tx) => {
    let added = 0; const skipped: string[] = [];
    for (const p of b.rows) {
      const [dupe] = await tx`select 1 from products where lower(sku) = ${p.sku.toLowerCase()}`;
      if (dupe) { skipped.push(p.sku); continue; }
      await insertProduct(tx, p, c.get("user")!.id);
      added++;
    }
    await audit(c, tx, "imported", "product", "", { added, skipped: skipped.length });
    return { added, skipped };
  });
  return c.json(result);
});

route("patch", "/admin/products/:id", "inventory", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject(product).partial());
  await c.get("sql").begin(async (tx) => {
    const { category, specs, ...plain } = b;
    const set: Record<string, unknown> = { ...plain };
    if (category) set.category_id = await categoryId(tx, category);
    if (specs) set.specs = tx.json(specs);
    if (!Object.keys(set).length) fail(400, "Nothing to change.");
    const [old] = await tx`select name, price_paise from products where id = ${id} and not archived for update`;
    if (!old) fail(404, "That product no longer exists.");
    await tx`update products set ${tx(set as Record<string, string>)} where id = ${id}`;
    await audit(c, tx, "edited", "product", id, { name: b.name ?? old.name, ...(b.price_paise !== undefined && b.price_paise !== old.price_paise ? { old_price_paise: old.price_paise, new_price_paise: b.price_paise } : {}) });
  });
  return c.json({ ok: true });
});

route("delete", "/admin/products/:id", "admin", async (c) => {
  const id = idParam(c), sql = c.get("sql");
  const [r] = await sql`update products set archived = true, sku = sku || ' (removed ' || id || ')', slug = slug || '-removed-' || id where id = ${id} and not archived returning name`;
  if (!r) fail(404, "That product no longer exists.");
  await audit(c, sql, "removed", "product", id, { name: r.name });
  return c.json({ ok: true });
});

const MAGIC: [string, (b: Uint8Array) => boolean][] = [
  ["jpg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["png", (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)],
  ["webp", (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP"],
];

route("post", "/admin/products/:id/image", "inventory", async (c) => {
  const id = idParam(c), sql = c.get("sql"), MAX = 3 * 1024 * 1024;
  if (Number(c.req.header("content-length") ?? MAX * 2) > MAX + 10_000) fail(413, "Use an image smaller than 3 MB.");
  const [p] = await sql`select image_key from products where id = ${id} and not archived`;
  if (!p) fail(404, "That product no longer exists.");
  const file = (await c.req.formData()).get("image");
  if (!file || typeof file === "string") fail(400, "Choose an image.");
  const bytes = new Uint8Array(await (file as File).arrayBuffer());
  if (bytes.length > MAX) fail(413, "Use an image smaller than 3 MB.");
  // The type comes from the file's own bytes. The name and type the browser sent are ignored.
  const kind = MAGIC.find(([, test]) => test(bytes))?.[0];
  if (!kind) fail(415, "Use a JPG, PNG or WebP image.");
  const key = `products/${crypto.randomUUID()}.${kind}`;
  await c.env.MEDIA.put(key, bytes);
  await sql`update products set image_key = ${key} where id = ${id}`;
  if (p.image_key) await c.env.MEDIA.delete(p.image_key);
  await audit(c, sql, "changed image", "product", id);
  return c.json({ image_key: key });
});

route("post", "/admin/stock", "inventory", async (c) => {
  const b = await body(c, z.strictObject({
    product_id: z.number().int().positive(), kind: z.enum(MOVEMENTS), qty: z.number().int().min(-100000).max(100000).refine((v) => v !== 0, "can't be zero"),
    unit_cost_paise: f.paise.nullable().default(null), note: f.text(300).default(""), moved_on: f.date.optional(),
  }));
  if (b.kind !== "adjustment" && b.qty < 0) fail(400, "Enter a quantity above zero.");
  const delta = b.kind === "wastage" ? -b.qty : b.qty;
  const stock = await c.get("sql").begin(async (tx) => {
    const [p] = await tx`select stock, cost_paise, name from products where id = ${b.product_id} and not archived for update`;
    if (!p) fail(404, "That product no longer exists.");
    if (p.stock + delta < 0) fail(409, `Only ${p.stock} in stock.`);
    let cost = p.cost_paise as number | null;
    if (b.kind === "purchase" && b.unit_cost_paise !== null)
      cost = cost === null || p.stock === 0 ? b.unit_cost_paise : Math.round((p.stock * cost + delta * b.unit_cost_paise) / (p.stock + delta)); // weighted average
    await tx`update products set stock = stock + ${delta}, cost_paise = ${cost} where id = ${b.product_id}`;
    await tx`insert into stock_movements (product_id, kind, qty, unit_cost_paise, note, moved_on, created_by)
      values (${b.product_id}, ${b.kind}, ${delta}, ${b.kind === "purchase" ? b.unit_cost_paise : p.cost_paise}, ${b.note}, coalesce(${b.moved_on ?? null}::date, (now() at time zone 'Asia/Kolkata')::date), ${c.get("user")!.id})`;
    await audit(c, tx, `stock ${b.kind}`, "product", b.product_id, { name: p.name, qty: delta });
    return p.stock + delta;
  });
  return c.json({ stock });
});

route("get", "/admin/stock/history", "inventory", async (c) => {
  const q = query(c, z.strictObject({ page: f.page, size: f.size, product: z.string().regex(/^\d{0,12}$/).default("") })), sql = c.get("sql");
  const where = q.product ? sql`where m.product_id = ${Number(q.product)}` : sql``;
  const [t] = await sql`select count(*)::int as total from stock_movements m ${where}`;
  const items = await sql`select m.id, m.kind, m.qty, m.unit_cost_paise, m.note, m.moved_on, p.name, p.sku, u.name as by from stock_movements m join products p on p.id = m.product_id left join users u on u.id = m.created_by ${where} order by m.moved_on desc, m.id desc limit ${q.size} offset ${(q.page - 1) * q.size}`;
  return c.json({ items, total: t!.total, page: q.page, pages: Math.max(1, Math.ceil(t!.total / q.size)) });
});

route("get", "/admin/inventory/fast", "inventory", async (c) =>
  c.json(await c.get("sql")`
    select p.id, p.name, p.sku, c.name as category, p.stock, sum(i.qty)::int as sold, round(p.stock / (sum(i.qty) / 30.0))::int as days_left
    from bill_items i join bills b on b.id = i.bill_id join products p on p.id = i.product_id join categories c on c.id = p.category_id
    where b.kind = 'invoice' and b.status not in ('cancelled','refunded') and b.bill_date > (now() at time zone 'Asia/Kolkata')::date - 30 and not p.archived
    group by p.id, c.name order by sold desc, p.name limit 25`));

import { z } from "zod";
import { audit, body, f, fail, idParam, limit, route } from "../core.ts";

route("get", "/shop/products/:slug/reviews", "public", async (c) => c.json(await c.get("sql")`
  select r.id, r.stars, r.body, r.created_at, split_part(u.name, ' ', 1) as name from reviews r join users u on u.id = r.user_id join products p on p.id = r.product_id
  where p.slug = ${c.req.param("slug")!} and p.published and not p.archived and not r.hidden order by r.id desc limit 50`));

// Only someone who has received the part can review it, once. Writing again replaces the first review.
route("post", "/account/reviews", "user", async (c) => {
  const b = await body(c, z.strictObject({ product_id: z.number().int().positive(), stars: z.number().int().min(1).max(5), body: f.text(1000).default("") })), sql = c.get("sql"), me = c.get("user")!;
  await limit(sql, `review:${me.id}`, 30, 3600);
  const [got] = await sql`select 1 from bill_items i join bills b on b.id = i.bill_id where b.user_id = ${me.id} and i.product_id = ${b.product_id} and b.status = 'delivered' limit 1`;
  if (!got) fail(403, "You can review a part after it has been delivered to you.");
  await sql`insert into reviews (product_id, user_id, stars, body) values (${b.product_id}, ${me.id}, ${b.stars}, ${b.body}) on conflict (product_id, user_id) do update set stars = excluded.stars, body = excluded.body, created_at = now()`;
  return c.json({ ok: true }, 201);
});

route("get", "/admin/reviews", "admin", async (c) => c.json(await c.get("sql")`select r.id, r.stars, r.body, r.hidden, r.created_at, u.name, p.name as product, p.slug from reviews r join users u on u.id = r.user_id join products p on p.id = r.product_id order by r.id desc limit 300`));
route("patch", "/admin/reviews/:id", "admin", async (c) => {
  const id = idParam(c), b = await body(c, z.strictObject({ hidden: z.boolean() })), [r] = await c.get("sql")`update reviews set hidden = ${b.hidden} where id = ${id} returning id`;
  if (!r) fail(404, "That review no longer exists.");
  await audit(c, c.get("sql"), b.hidden ? "hid" : "showed", "review", id);
  return c.json({ ok: true });
});

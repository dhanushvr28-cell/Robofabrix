import { gunzipSync, gzipSync } from "node:zlib";
import { z } from "zod";
import { MODEL_LIMIT, readModel } from "../../shared/model-file.ts";
import { audit, f, fail, idParam, route, upload } from "../core.ts";

/** A page that loads fast, and a banner people will look through to the end. */
const MOST = 8;

route("get", "/shop/banners", "public", async (c) => c.json(await c.get("sql")`
  select b.id, b.title, b.text, b.model_key, p.slug from banners b
  left join products p on p.id = b.product_id and p.published and not p.archived order by b.id desc limit ${MOST}`));

route("get", "/admin/banners", "admin", async (c) => c.json({ most: MOST, items: await c.get("sql")`
  select b.id, b.title, b.text, b.model_key, p.name as product, (p.published and not p.archived) as on_sale, b.created_at, u.name as by from banners b
  left join products p on p.id = b.product_id left join users u on u.id = b.created_by order by b.id desc` }));

route("post", "/admin/banners", "admin", async (c) => {
  const { data, bytes: sent } = await upload(c, z.strictObject({ title: f.req(80), text: f.text(240).default(""), product_id: z.string().regex(/^\d{0,12}$/).default("") }), "model", MODEL_LIMIT.bytes, "This design is too large. Leave out small parts and export it again."), sql = c.get("sql");
  if (!sent) fail(400, "Choose a STEP file.");
  // Browsers send it zipped. The limit stops a small file that unzips into a huge one.
  let bytes = sent;
  if (sent[0] === 0x1f && sent[1] === 0x8b) {
    try { bytes = new Uint8Array(gunzipSync(sent, { maxOutputLength: MODEL_LIMIT.bytes })); } catch { fail(415, "That isn't a design made from a STEP file."); }
  }
  // Every byte has to fit the format, so nothing but a drawable model can be stored.
  if (!readModel(bytes.buffer)) fail(415, "That isn't a design made from a STEP file.");
  const [n] = await sql`select count(*)::int as posted from banners`;
  if (n!.posted >= MOST) fail(409, `The banner holds ${MOST} designs. Remove one first.`);
  const key = `banners/${crypto.randomUUID()}.rfm`;
  const zipped = gzipSync(bytes);
  // Vercel sends at most 4.5 MB in one reply, so a larger design could be stored but never shown.
  if (zipped.length > 4_000_000) fail(413, "This design is too large. Leave out small parts and export it again.");
  await c.env.MEDIA.put(key, new Uint8Array(zipped));
  try {
    const [b] = await sql`insert into banners (title, text, product_id, model_key, created_by) values (${data.title}, ${data.text}, ${data.product_id ? Number(data.product_id) : null}, ${key}, ${c.get("user")!.id}) returning id`;
    await audit(c, sql, "posted", "design", b!.id, { name: data.title });
    return c.json({ id: b!.id }, 201);
  } catch (e) { await c.env.MEDIA.delete(key); throw e; }
});

route("delete", "/admin/banners/:id", "admin", async (c) => {
  const id = idParam(c), sql = c.get("sql"), [b] = await sql`delete from banners where id = ${id} returning title, model_key`;
  if (!b) fail(404, "That design was already removed.");
  await c.env.MEDIA.delete(b.model_key);
  await audit(c, sql, "removed", "design", id, { name: b.title });
  return c.json({ ok: true });
});

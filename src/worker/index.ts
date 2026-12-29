import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { mediaStore } from "./media.ts";
import { api, connect, type AppEnv, type Ctx, type Sql } from "./core.ts";
import { cookieName, loadSession } from "./routes/auth.ts";
import "./routes/shop.ts";
import "./routes/account.ts";
import "./routes/inventory.ts";
import "./routes/banner.ts";
import "./routes/enquiries.ts";
import "./routes/bills.ts";
import "./routes/insights.ts";
import "./routes/work.ts";
import "./routes/management.ts";

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (c.req.path.startsWith("/api/")) {
    h.set("Cache-Control", "no-store");
    h.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  }
});

app.use("/api/*", async (c, next) => (c.req.path.includes("%00") || c.req.path.includes("\0") ? c.json({ error: "Not found." }, 404) : next()));

// Cross-site request forgery: a request that changes data must come from our own pages.
app.use("/api/*", async (c, next) => {
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.path !== "/api/webhooks/razorpay") {
    const origin = c.req.header("origin");
    const allowed = [new URL(c.req.url).origin, c.env.APP_URL];
    if (!origin || !allowed.includes(origin)) return c.json({ error: "This request came from another site and was blocked." }, 403);
  }
  await next();
});

const database = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  const sql = connect(c.env.DATABASE_URL);
  c.set("sql", sql);
  c.set("media", mediaStore(sql));
  try { await next(); } finally {
    // About one request in 200 also clears expired sessions, reset links and old rate-limit counters.
    c.executionCtx.waitUntil((Math.random() < 0.005 ? cleanUp(sql).catch(console.error) : Promise.resolve()).then(() => sql.end({ timeout: 5 })));
  }
};
app.use("/api/*", database);
app.use("/media/*", database);

app.use("/api/*", async (c, next) => {
  c.set("user", null);
  c.set("sessionHash", null);
  const token = getCookie(c, cookieName(c as Ctx));
  if (token) await loadSession(c as Ctx, token);
  await next();
});

app.route("/api", api);
app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));

// Images live in the database. Only files under products/ with a name we generated can be read, through here.
app.get("/media/products/:file", async (c) => {
  const file = c.req.param("file");
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(file)) return c.text("Not found", 404);
  const obj = await c.get("media").get(`products/${file}`);
  if (!obj) return c.text("Not found", 404);
  const type = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[file.split(".")[1]!]!;
  return new Response(obj, {
    headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
});
// Display copies of banner designs. The server made each one's name and zipped it, so the browser unzips it on arrival.
app.get("/media/banners/:file", async (c) => {
  const file = c.req.param("file");
  if (!/^[0-9a-f-]{36}\.rfm$/.test(file)) return c.text("Not found", 404);
  const obj = await c.get("media").get(`banners/${file}`);
  if (!obj) return c.text("Not found", 404);
  return new Response(obj, {
    headers: { "Content-Type": "application/octet-stream", "Content-Encoding": "gzip", "Cache-Control": "public, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
});
app.all("/media/*", (c) => c.text("Not found", 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  const code = (err as { code?: string }).code;
  if (code === "23505") return c.json({ error: "That already exists. Use a different value." }, 409);
  if (code === "23503") return c.json({ error: "Something this refers to no longer exists." }, 409);
  if (code === "23514") return c.json({ error: "One of the values isn't allowed." }, 400);
  console.error(err);
  return c.json({ error: "The server couldn't finish that. Try again." }, 500);
});

async function cleanUp(sql: Sql) {
  await sql`delete from sessions where expires_at < now()`;
  await sql`delete from password_resets where expires_at < now()`;
  await sql`delete from rate_limits where window_start < now() - interval '1 day'`;
}

export default app;

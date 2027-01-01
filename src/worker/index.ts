import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { api, connect, type AppEnv, type Ctx } from "./core.ts";
import { settle } from "./mail.ts";
import { cookieName, loadSession } from "./routes/auth.ts";
import "./routes/shop.ts";
import "./routes/account.ts";
import "./routes/inventory.ts";
import "./routes/banner.ts";
import "./routes/enquiries.ts";
import "./routes/bills.ts";
import "./routes/insights.ts";
import "./routes/work.ts";
import "./routes/support.ts";
import "./routes/tech.ts";
import "./routes/reviews.ts";
import "./routes/integrations.ts";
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

app.use("/api/*", async (c, next) => {
  const sql = connect(c.env.HYPERDRIVE.connectionString);
  c.set("sql", sql);
  c.set("user", null);
  c.set("sessionHash", null);
  try {
    const token = getCookie(c, cookieName(c as Ctx));
    if (token) await loadSession(c as Ctx, token);
    await next();
  } finally {
    c.executionCtx.waitUntil(settle(sql).then(() => sql.end({ timeout: 5 })));
  }
});

app.route("/api", api);
app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));

// Images live in a private bucket. Only files under products/ with a name we generated can be read, through here.
app.get("/media/products/:file", async (c) => {
  const file = c.req.param("file");
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(file)) return c.text("Not found", 404);
  const obj = await c.env.MEDIA.get(`products/${file}`);
  if (!obj) return c.text("Not found", 404);
  const type = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[file.split(".")[1]!]!;
  return new Response(obj.body, {
    headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
});
// Display copies of banner designs. The server made each one's name and zipped it, so the browser unzips it on arrival.
app.get("/media/banners/:file", async (c) => {
  const file = c.req.param("file");
  if (!/^[0-9a-f-]{36}\.rfm$/.test(file)) return c.text("Not found", 404);
  const obj = await c.env.MEDIA.get(`banners/${file}`);
  if (!obj) return c.text("Not found", 404);
  return new Response(obj.body, {
    encodeBody: "manual",
    headers: { "Content-Type": "application/octet-stream", "Content-Encoding": "gzip", "Cache-Control": "public, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
});
app.all("/media/*", (c) => c.text("Not found", 404));
app.all("*", async (c) => {
  const r = await c.env.ASSETS.fetch(c.req.raw);
  return new Response(r.body, r); // a copy, because the original's headers are read-only
});

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  const code = (err as { code?: string }).code;
  if (code === "23505") return c.json({ error: "That already exists. Use a different value." }, 409);
  if (code === "23503") return c.json({ error: "Something this refers to no longer exists." }, 409);
  if (code === "23514") return c.json({ error: "One of the values isn't allowed." }, 400);
  console.error(err);
  return c.json({ error: "The server couldn't finish that. Try again." }, 500);
});

export default {
  fetch: app.fetch,
  // Daily clean-up of expired sessions, reset links and rate-limit counters.
  async scheduled(_e, env) {
    const sql = connect(env.HYPERDRIVE.connectionString);
    await sql`delete from sessions where expires_at < now()`;
    await sql`delete from password_resets where expires_at < now()`;
    await sql`delete from email_codes where expires_at < now()`;
    await sql`delete from rate_limits where window_start < now() - interval '1 day'`;
    await sql.end();
  },
} satisfies ExportedHandler<AppEnv["Bindings"]>;

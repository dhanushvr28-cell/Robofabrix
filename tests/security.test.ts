// Attacks the running site. Start it first with "npm run dev", then run "npm test". Use a local test database, never the live one.
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "../scripts/_db.ts";
import { readModel, writeModel } from "../src/shared/model-file.ts";
import { hashPassword, sha256 } from "../src/worker/crypto.ts";
import { registry } from "../src/worker/core.ts";
import worker from "../src/worker/index.ts";

const BASE = "http://localhost:8787", PW = "correct horse battery", TAG = `sec${Date.now()}`;
const mail = (n: string) => `${TAG}-${n}@example.com`;

class Client {
  cookie = "";
  async req(method: string, path: string, data?: unknown, headers: Record<string, string> = {}) {
    const form = data instanceof FormData;
    const h: Record<string, string> = { origin: BASE, ...(this.cookie ? { cookie: this.cookie } : {}), ...(data !== undefined && !form ? { "content-type": "application/json" } : {}), ...headers };
    for (const k of Object.keys(h)) if (h[k] === "") delete h[k];
    const r = await fetch(BASE + path, { method, headers: h, body: data === undefined ? undefined : form ? data : typeof data === "string" ? data : JSON.stringify(data), redirect: "manual" });
    const set = r.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0]!;
    const text = await r.text();
    let json: any; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, headers: r.headers, text, json };
  }
  async login(who: string, password = PW) { const r = await this.req("POST", "/api/auth/login", { email: mail(who), password }); expect(r.status).toBe(200); return this; }
}
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));
const source = () => files("src").map((f) => [f, readFileSync(f, "utf8")] as const);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const anon = new Client(), admin = new Client(), staff = new Client(), shopper = new Client(), other = new Client();
const id: Record<string, number> = {};
let productId = 0, slug = "";
const address = { name: "Test", phone: "9000000000", address: "1 Test Road", city: "Salem", state: "Tamil Nadu", pincode: "636001", gstin: "", payment_mode: "cod" };
const order = (c: Client, over: object = {}) => c.req("POST", "/api/account/orders", { ...address, items: [{ product_id: productId, qty: 1 }], ...over });

beforeAll(async () => {
  const hash = await hashPassword(PW);
  for (const [n, role, perms] of [["admin", "admin", []], ["staff", "employee", ["tasks"]], ["shopper", "customer", []], ["other", "customer", []], ["off", "employee", ["tasks"]]] as const)
    id[n] = (await sql`insert into users (email, name, role, permissions, password_hash, active) values (${mail(n)}, ${n}, ${role}, ${sql.json([...perms])}, ${hash}, ${n !== "off"}) returning id`)[0]!.id;
  await sql`delete from rate_limits`;
  await admin.login("admin"); await staff.login("staff"); await shopper.login("shopper"); await other.login("other");
  const r = await admin.req("POST", "/api/admin/products", { name: `${TAG} part`, sku: TAG, category: "Motors", price_paise: 250000, cost_paise: 100000, stock: 50 });
  productId = r.json.id;
  slug = (await sql`select slug from products where id = ${productId}`)[0]!.slug;
});
beforeEach(() => sql`delete from rate_limits`);
afterAll(async () => {
  await sql`delete from bills where user_id in ${sql(Object.values(id))}`;
  await sql`delete from banners where title like ${`${TAG}%`}`;
  await sql`delete from products where sku like ${`${TAG}%`}`;
  await sql`delete from enquiries where customer_name like ${`%${TAG}%`}`;
  await sql`delete from users where email like ${`${TAG}%`}`;
  await sql`delete from rate_limits`;
  await sql.end();
});

describe("1. SQL injection", () => {
  const attacks = ["' OR '1'='1", "'; drop table users; --", "%' union select password_hash from users --", "1) or pg_sleep(5)--", "\\'; select 1", "\u0000"];
  it("treats attack text as plain text in every search box", async () => {
    for (const a of attacks) for (const p of ["/shop/products?search=", "/shop/products?category=", "/admin/products?search=", "/admin/bills?search=", "/admin/enquiries?search=", "/admin/search?q=", "/admin/customers?search=", "/admin/products/pick?search="]) {
      const t = Date.now(), r = await admin.req("GET", `/api${p}${encodeURIComponent(a)}`);
      expect([200, 400], `${p}${a}`).toContain(r.status);
      expect(r.text).not.toContain("scrypt$");
      expect(Date.now() - t).toBeLessThan(4000);
      if (p.startsWith("/shop") && r.status === 200) expect(r.json.total).toBe(0);
    }
  });
  it("rejects attacks in sorting, ids, dates and login", async () => {
    for (const p of ["/shop/products?sort=price;drop table users", "/shop/products?ids=1,2);drop table users", "/admin/bills?from=2026-01-01' or 1=1--", "/admin/bills/1 or 1=1", "/admin/bills?page=1;select 1", "/shop/products/a\u0000b"]) expect([400, 404]).toContain((await admin.req("GET", `/api${encodeURI(p)}`)).status);
    expect((await anon.req("POST", "/api/auth/login", { email: "admin@example.com' or '1'='1", password: "x" })).status).toBe(400);
    expect((await anon.req("POST", "/api/auth/login", { email: mail("admin"), password: "' or '1'='1" })).status).toBe(401);
    expect((await sql`select count(*)::int as n from users`)[0]!.n).toBeGreaterThan(0);
  });
  it("never builds SQL from strings in the Worker", () => { for (const [f, t] of source().filter(([f]) => f.includes("worker"))) expect(t, f).not.toMatch(/\.unsafe\(/); });
});

describe("2. Cross-site scripting", () => {
  it("stores markup as text and only ever returns it as JSON", async () => {
    const x = `<img src=x onerror=alert(1)> ${TAG}`;
    const r = await anon.req("POST", "/api/shop/enquiries", { name: x, phone: "9000000000", email: "a@example.com", channel: "ecommerce", message: "<script>alert(1)</script>" });
    expect(r.status).toBe(201);
    const l = await admin.req("GET", `/api/admin/enquiries?search=${encodeURIComponent(TAG)}`);
    expect(l.headers.get("content-type")).toContain("application/json");
    expect(l.headers.get("x-content-type-options")).toBe("nosniff");
    expect(l.json.items[0].customer_name).toBe(x);
  });
  it("never injects raw HTML in the web app", () => { for (const [f, t] of source()) expect(t, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML|document\.write/); });
  it("sends a policy that blocks inline and foreign scripts", async () => {
    for (const p of ["/", "/admin", "/shop"]) {
      const csp = (await anon.req("GET", p)).headers.get("content-security-policy") ?? "", script = csp.match(/script-src ([^;]+)/)?.[1] ?? "";
      expect(script).toContain("'self'"); expect(script).not.toMatch(/unsafe|\*/); expect(csp).toContain("frame-ancestors 'none'"); expect(csp).toContain("object-src 'none'");
    }
  });
});

describe("3. Cross-site request forgery", () => {
  it("blocks every kind of change that comes from another site, or from nowhere", async () => {
    for (const origin of ["https://evil.example", "null", "http://localhost:8787.evil.example", ""])
      for (const [m, p] of [["POST", "/auth/logout"], ["POST", "/admin/stock"], ["PATCH", "/account/profile"], ["DELETE", `/admin/products/${productId}`]] as const)
        expect((await admin.req(m, `/api${p}`, {}, { origin })).status, `${origin} ${p}`).toBe(403);
    expect((await admin.req("GET", "/api/auth/me")).json.user).toBeTruthy();
  });
  it("refuses form posts dressed up as JSON", async () => expect((await admin.req("POST", "/api/admin/stock", "a=1", { "content-type": "text/plain" })).status).toBe(415));
});

describe("4. Server-side request forgery", () => {
  it("has no input that makes the server open an address", async () => {
    expect((await admin.req("PATCH", `/api/admin/products/${productId}`, { image_url: "http://169.254.169.254/" })).status).toBe(400);
    expect((await admin.req("PATCH", `/api/admin/products/${productId}`, { image_key: "http://169.254.169.254/" })).status).toBe(400);
    expect((await admin.req("PATCH", `/api/admin/products/${productId}`, { model: "http://169.254.169.254/x.glb" })).status).toBe(400);
    const targets = source().filter(([f]) => f.includes("worker")).flatMap(([, t]) => [...t.matchAll(/\bfetch\(\s*([^,)]+)/g)].map((m) => m[1]!)).filter((t) => t !== "c.req.raw");
    expect(targets.sort()).toEqual(['"https://api.resend.com/emails"', "`${API}${path}`"]);
    expect(readFileSync("src/worker/razorpay.ts", "utf8")).toContain('const API = "https://api.razorpay.com/v1";');
    // the only changing part of that last address is a payment id made of letters and numbers
    const o = (await order(shopper)).json;
    for (const id of ["../orders", "pay_1/../../x", "http://169.254.169.254/"]) expect((await shopper.req("POST", `/api/account/orders/${o.id}/verify`, { razorpay_payment_id: id, razorpay_order_id: "order_1", razorpay_signature: "0" })).status).toBe(400);
  });
});

describe("5. Misconfigured CORS", () => {
  it("gives other sites no access", async () => {
    for (const m of ["GET", "OPTIONS"]) {
      const r = await admin.req(m, "/api/auth/me", undefined, { origin: "https://evil.example", "access-control-request-method": "GET" });
      expect(r.headers.get("access-control-allow-origin")).toBeNull(); expect(r.headers.get("access-control-allow-credentials")).toBeNull();
    }
  });
});

describe("6. Remote code execution", () => {
  it("never runs text as code or starts a program", () => { for (const [f, t] of source()) expect(t, f).not.toMatch(/\beval\(|new Function|child_process|vm\b.*runIn|setTimeout\(\s*["'`]/); });
  it("isn't fooled by prototype pollution", async () => {
    expect((await admin.req("PATCH", `/api/admin/products/${productId}`, '{"__proto__":{"role":"admin"},"name":"x"}')).status).toBe(400);
    expect((await shopper.req("GET", "/api/admin/staff")).status).toBe(403);
  });
});

describe("7 and 16. Prompt injection and AI permissions", () => {
  it("contains no AI model, so there is nothing to inject into or over-permit", () => {
    const deps = Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies).join(" ");
    expect(deps).not.toMatch(/openai|anthropic|langchain|gemini|\bai\b/);
    for (const [f, t] of source()) expect(t, f).not.toMatch(/api\.openai|api\.anthropic|generativelanguage|env\.AI\b/);
  });
});

describe("8. Session hijacking", () => {
  it("hides the cookie from scripts and stores only a hash", async () => {
    const c = new Client(), r = await c.req("POST", "/api/auth/login", { email: mail("shopper"), password: PW }), set = r.headers.get("set-cookie")!;
    expect(set).toMatch(/HttpOnly/i); expect(set).toMatch(/SameSite=Lax/i);
    const token = c.cookie.split("=")[1]!;
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect((await sql`select 1 from sessions where token_hash = ${token}`).length).toBe(0);
    expect((await sql`select 1 from sessions where token_hash = ${sha256(token)}`).length).toBe(1);
  });
  it("uses a Secure, host-locked cookie on HTTPS", async () => {
    const env = { HYPERDRIVE: { connectionString: readFileSync(".dev.vars", "utf8").match(/DATABASE_URL="([^"]+)"/)![1] }, APP_URL: "https://shop.test" } as never;
    const r = await worker.fetch(new Request("https://shop.test/api/auth/login", { method: "POST", headers: { origin: "https://shop.test", "content-type": "application/json" }, body: JSON.stringify({ email: mail("shopper"), password: PW }) }) as never, env, { waitUntil() {}, passThroughOnException() {} } as never);
    expect(r.headers.get("set-cookie")).toMatch(/^__Host-rf_session=.*Path=\/.*HttpOnly.*Secure/i);
  });
  it("gives a new session at sign-in, and ends it at sign-out", async () => {
    const c = await new Client().login("shopper"), first = c.cookie;
    await c.login("shopper"); expect(c.cookie).not.toBe(first);
    const old = new Client(); old.cookie = first; expect((await old.req("GET", "/api/auth/me")).json.user).toBeNull();
    const kept = c.cookie; await c.req("POST", "/api/auth/logout", {}); old.cookie = kept; expect((await old.req("GET", "/api/auth/me")).json.user).toBeNull();
  });
  it("signs out other devices when the password changes, and idle staff after two hours", async () => {
    const a = await new Client().login("other"), b = await new Client().login("other");
    expect((await a.req("POST", "/api/auth/password", { current: PW, password: "another long password" })).status).toBe(200);
    expect((await b.req("GET", "/api/auth/me")).json.user).toBeNull(); expect((await a.req("GET", "/api/auth/me")).json.user).toBeTruthy();
    await a.req("POST", "/api/auth/password", { current: "another long password", password: PW }); await other.login("other");
    const s = await new Client().login("staff");
    await sql`update sessions set last_seen_at = now() - interval '3 hours' where token_hash = ${sha256(s.cookie.split("=")[1]!)}`;
    expect((await s.req("GET", "/api/auth/me")).json.user).toBeNull();
  });
});

describe("9. Exposed API keys", () => {
  it("ships no secret in the web files or the code", () => {
    const secret = /rzp_(live|test)_\w{8}|\bre_[A-Za-z0-9]{12}|sk_(live|test)_|AKIA[0-9A-Z]{16}|-----BEGIN|postgres(ql)?:\/\/[^\s"']+:[^\s"']+@/;
    for (const f of [...files("dist"), ...files("src"), "wrangler.jsonc"].filter((f) => /\.(js|css|html|tsx?|jsonc)$/.test(f))) expect(readFileSync(f, "utf8").match(secret)?.[0], f).toBeUndefined();
    expect(readFileSync(".gitignore", "utf8")).toContain(".dev.vars");
  });
  it("serves no private file or map", async () => {
    for (const p of ["/.dev.vars", "/.env", "/wrangler.jsonc", "/.git/config", "/package.json", "/db/001_init.sql"]) expect((await anon.req("GET", p)).text, p).toContain("<!doctype html>");
    for (const p of ["/shop", "/admin", "/staff"]) expect((await anon.req("HEAD", p)).status, p).toBe(200); // search engines and link previews
    expect(files("dist").filter((f) => f.endsWith(".map"))).toEqual([]);
    expect(Object.keys((await anon.req("GET", "/api/config")).json).join()).not.toMatch(/secret|key|token/);
  });
});

const url = (p: string) => `/api${p.replace(/:id/g, "1").replace(":slug", slug)}`;
describe("10. Unauthenticated endpoints", () => {
  it("answers strangers only on the routes meant for them", async () => {
    expect(registry.length).toBeGreaterThan(45);
    for (const r of registry.filter((r) => r.access !== "public")) expect((await anon.req(r.method.toUpperCase(), url(r.path), r.method === "get" ? undefined : {})).status, `${r.method} ${r.path}`).toBe(401);
    expect(registry.filter((r) => r.access === "public").map((r) => `${r.method} ${r.path}`).sort()).toEqual(["get /auth/me", "get /config", "get /shop/banners", "get /shop/categories", "get /shop/products", "get /shop/products/:slug", "get /shop/products/:slug/reviews", "get /sitemap.xml", "post /auth/forgot", "post /auth/login", "post /auth/logout", "post /auth/reset", "post /auth/signup", "post /shop/enquiries", "post /webhooks/razorpay"]);
  });
  it("doesn't show shoppers purchase costs or exact stock", async () => { for (const p of [`/api/shop/products/${slug}`, "/api/shop/products"]) expect((await anon.req("GET", p)).text).not.toMatch(/cost|"stock"/); });
});

describe("11. Mass assignment", () => {
  it("rejects fields that a request has no business sending", async () => {
    const c = new Client();
    for (const extra of [{ role: "admin" }, { permissions: ["pnl"] }, { active: true }, { id: 1 }]) expect((await c.req("POST", "/api/auth/signup", { name: "x", email: mail("mass"), password: PW, ...extra })).status).toBe(400);
    expect((await shopper.req("PATCH", "/api/account/profile", { name: "x", phone: "", address: "", city: "", state: "", pincode: "", role: "admin" })).status).toBe(400);
    expect((await order(shopper, { total_paise: 1 })).status).toBe(400);
    expect((await order(shopper, { items: [{ product_id: productId, qty: 1, unit_price_paise: 1 }] })).status).toBe(400);
    expect((await order(shopper, { payment_status: "paid" })).status).toBe(400);
    expect((await sql`select role from users where id = ${id.shopper!}`)[0]!.role).toBe("customer");
  });
  it("prices an order from the database", async () => { const r = await order(shopper); expect(r.status).toBe(201); expect(r.json.total_paise).toBe(250000); });
});

describe("12. Unverified webhooks", () => {
  const secret = "local-test-webhook-secret", sign = (b: string) => createHmac("sha256", secret).update(b).digest("hex");
  const event = (order_id: string, amount: number, pay = `pay_${TAG}`) => JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: pay, order_id, amount, currency: "INR" } } } });
  const hook = (b: string, sig: string) => anon.req("POST", "/api/webhooks/razorpay", b, { origin: "", "x-razorpay-signature": sig });
  it("believes only messages signed with our secret, once, for the right amount", async () => {
    const o = (await order(shopper)).json, rz = `order_${TAG}`, paid = async () => (await sql`select payment_status as s from bills where id = ${o.id}`)[0]!.s;
    await sql`update bills set razorpay_order_id = ${rz} where id = ${o.id}`;
    const good = event(rz, 250000);
    for (const sig of ["", "0".repeat(64), sign(good + " "), createHmac("sha256", "guess").update(good).digest("hex")]) expect((await hook(good, sig)).status).toBe(401);
    expect(await paid()).toBe("unpaid");
    const cheap = event(rz, 100, `pay_cheap_${TAG}`); await hook(cheap, sign(cheap)); expect(await paid()).toBe("unpaid");
    expect((await hook(good, sign(good))).status).toBe(200); expect(await paid()).toBe("paid");
    expect((await hook(good, sign(good))).status).toBe(200);
    expect((await sql`select count(*)::int as n from audit_log where action = 'payment received' and entity_id = ${String(o.id)}`)[0]!.n).toBe(1);
  });
});

describe("12. Payment receipts from the browser", () => {
  it("never marks an order paid on the shopper's word alone", async () => {
    const o = (await order(shopper)).json, rz = `order_r${TAG}`, receipt = { razorpay_payment_id: `pay_r${TAG}`, razorpay_order_id: rz, razorpay_signature: "0".repeat(64) };
    await sql`update bills set razorpay_order_id = ${rz} where id = ${o.id}`;
    for (const c of [shopper, other]) expect((await c.req("POST", `/api/account/orders/${o.id}/verify`, receipt)).status).toBeGreaterThanOrEqual(400);
    expect((await sql`select payment_status as s from bills where id = ${o.id}`)[0]!.s).toBe("unpaid");
  });
});

describe("13 and 15. Storage and file uploads", () => {
  const send = (bytes: BlobPart, name: string, type: string, c = admin) => { const f = new FormData(); f.append("image", new Blob([bytes], { type }), name); return c.req("POST", `/api/admin/products/${productId}/image`, f); };
  it("refuses anything that isn't really a small image, whatever it claims to be", async () => {
    expect((await send("<script>alert(1)</script>", "a.png", "image/png")).status).toBe(415);
    expect((await send("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>", "a.svg", "image/svg+xml")).status).toBe(415);
    expect((await send("<?php system($_GET[0]);", "a.php.jpg", "image/jpeg")).status).toBe(415);
    expect((await send(new Uint8Array(3.5 * 1024 * 1024), "big.png", "image/png")).status).toBe(413);
    expect((await send(PNG, "a.png", "image/png", shopper)).status).toBe(403);
  });
  it("renames the file and serves it only as an image", async () => {
    const r = await send(PNG, "../../evil.html", "text/html"); expect(r.json.image_key).toMatch(/^products\/[0-9a-f-]{36}\.png$/);
    const g = await anon.req("GET", `/media/${r.json.image_key}`); expect(g.status).toBe(200); expect(g.headers.get("content-type")).toBe("image/png"); expect(g.headers.get("x-content-type-options")).toBe("nosniff"); expect(g.headers.get("content-security-policy")).toContain("sandbox");
  });
  it("lets nobody list or wander through the bucket", async () => {
    for (const p of ["/media/", "/media/products/", "/media/products/..%2f..%2fsecret", "/media/private/a.png", "/media/products/a.png"]) expect((await anon.req("GET", p)).status, p).toBe(404);
    expect(readFileSync("wrangler.jsonc", "utf8")).not.toMatch(/"public"\s*:\s*true/);
  });
});

describe("13 and 15. Banner designs", () => {
  const part = { color: [200, 30, 30] as [number, number, number], points: Uint16Array.from([0, 0, 0, 65535, 0, 0, 0, 65535, 65535]), normals: new Int16Array(9), index: Uint32Array.from([0, 1, 2]) };
  const good = () => new Uint8Array(writeModel({ size: [10, 20, 30], parts: [part] })), changed = (f: (v: DataView) => void) => { const b = good(); f(new DataView(b.buffer)); return b; };
  const post = (bytes: BlobPart | null, c = admin, over: Record<string, string> = {}) => { const f = new FormData(); for (const [k, v] of Object.entries({ title: `${TAG} design`, text: "", product_id: "", ...over })) f.append(k, v); if (bytes) f.append("model", new Blob([bytes]), "../../x.html"); return c.req("POST", "/api/admin/banners", f); };
  it("accepts only a complete model file, whatever it claims to be", async () => {
    const step = "ISO-10303-21; HEADER; ENDSEC; END-ISO-10303-21;";
    const bad: [string, BlobPart][] = [["page", "<script>alert(1)</script>".repeat(4)], ["raw STEP file", step], ["picture", PNG], ["cut short", good().slice(0, -4)], ["extra bytes", new Uint8Array([...good(), 0, 0, 0, 0])], ["corner that doesn't exist", changed((v) => v.setUint32(v.byteLength - 4, 9, true))],
      ["impossible count", changed((v) => v.setUint32(24, 0xffffffff, true))], ["impossible size", changed((v) => v.setFloat32(8, NaN, true))], ["no parts", changed((v) => v.setUint32(4, 0, true))]];
    for (const [what, b] of bad) expect((await post(b)).status, what).toBe(415);
    expect((await post(gzipSync(new Uint8Array(200 * 1024 * 1024)))).status, "zip bomb").toBe(415);
    const zipped = await post(gzipSync(good())); expect(zipped.status, "zipped design").toBe(201); await admin.req("DELETE", `/api/admin/banners/${zipped.json.id}`);
    expect((await post(null)).status).toBe(400);
    expect((await post(new Uint8Array(12.5 * 1024 * 1024))).status).toBe(413);
    expect((await post(good(), admin, { model_key: "banners/x" })).status).toBe(400); expect((await post(good(), admin, { title: "" })).status).toBe(400); expect((await post(good(), admin, { product_id: "1 or 1=1" })).status).toBe(400);
  });
  it("lets only the admin post and remove, and deletes the file with the design", async () => {
    for (const c of [staff, shopper]) { expect((await post(good(), c)).status).toBe(403); expect((await c.req("GET", "/api/admin/banners")).status).toBe(403); }
    const made = await post(good()); expect(made.status).toBe(201);
    const shown = (await anon.req("GET", "/api/shop/banners")).json.find((b: { id: number }) => b.id === made.json.id); expect(shown.model_key).toMatch(/^banners\/[0-9a-f-]{36}\.rfm$/); expect(Object.keys(shown).join()).not.toMatch(/by|created/);
    const g = await fetch(`${BASE}/media/${shown.model_key}`); expect(g.headers.get("content-type")).toBe("application/octet-stream"); expect(g.headers.get("content-security-policy")).toContain("sandbox"); expect(readModel(await g.arrayBuffer())?.parts[0]!.color).toEqual([200, 30, 30]);
    expect((await shopper.req("DELETE", `/api/admin/banners/${made.json.id}`)).status).toBe(403);
    expect((await admin.req("DELETE", `/api/admin/banners/${made.json.id}`)).status).toBe(200); expect((await admin.req("DELETE", `/api/admin/banners/${made.json.id}`)).status).toBe(404);
    expect((await fetch(`${BASE}/media/${shown.model_key}`)).status).toBe(404);
  });
  it("seals the STEP reader off from the network and from the pages", async () => {
    const [f] = readdirSync("dist/step"), csp = (await anon.req("GET", `/step/${f}`)).headers.get("content-security-policy") ?? "";
    expect(csp).toBe("default-src 'none'; script-src 'self' 'unsafe-eval'");
  });
});

describe("14. Input validation", () => {
  it("rejects impossible values", async () => {
    for (const qty of [0, -5, 1.5, 51, "1", null, 1e20]) expect((await order(shopper, { items: [{ product_id: productId, qty }] })).status, String(qty)).toBe(400);
    for (const bad of [{ pincode: "12" }, { phone: "abc" }, { gstin: "XYZ" }, { items: [] }, { payment_mode: "free" }, { name: "x".repeat(500) }]) expect((await order(shopper, bad)).status).toBe(400);
    expect((await admin.req("POST", "/api/admin/stock", { product_id: productId, kind: "wastage", qty: 999999 })).status).toBe(400);
    expect((await admin.req("POST", "/api/admin/stock", { product_id: productId, kind: "wastage", qty: 9999 })).status).toBe(409);
    expect((await anon.req("POST", "/api/auth/login", "{not json")).status).toBe(400);
    expect((await anon.req("POST", "/api/auth/login", `"${"x".repeat(600000)}"`)).status).toBe(413);
  });
  it("never sells the same last unit twice", async () => {
    const p = (await admin.req("POST", "/api/admin/products", { name: `${TAG} last`, sku: `${TAG}-last`, category: "Motors", price_paise: 300000, stock: 3 })).json.id;
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => order(i % 2 ? shopper : other, { items: [{ product_id: p, qty: 1 }] })));
    expect(rs.filter((r) => r.status === 201).length).toBe(3); expect(rs.filter((r) => r.status === 409).length).toBe(7);
    expect((await sql`select stock from products where id = ${p}`)[0]!.stock).toBe(0);
  });
});

describe("17. Privilege escalation", () => {
  it("keeps customers out of every staff route", async () => { for (const r of registry.filter((r) => !["public", "user"].includes(r.access))) expect((await shopper.req(r.method.toUpperCase(), url(r.path), r.method === "get" ? undefined : {})).status, `${r.method} ${r.path}`).toBe(403); });
  it("keeps employees inside the sections they were given", async () => { for (const r of registry.filter((r) => !["public", "user", "staff", "tasks"].includes(r.access))) expect((await staff.req(r.method.toUpperCase(), url(r.path), r.method === "get" ? undefined : {})).status, `${r.method} ${r.path}`).toBe(403); });
  it("lets nobody see or cancel another customer's order", async () => {
    const o = (await order(shopper)).json.id;
    expect((await other.req("GET", `/api/account/orders/${o}`)).status).toBe(404); expect((await other.req("POST", `/api/account/orders/${o}/cancel`, {})).status).toBe(409);
    expect((await shopper.req("GET", `/api/account/orders/${o}`)).status).toBe(200);
  });
  it("lets employees change only their own tasks", async () => {
    const [t] = await sql`insert into tasks (title, assignee_id) values ('not yours', ${id.admin!}) returning id`, [m] = await sql`insert into tasks (title, assignee_id) values ('yours', ${id.staff!}) returning id`;
    expect((await staff.req("PATCH", `/api/admin/tasks/${t!.id}`, { status: "completed" })).status).toBe(404);
    expect((await staff.req("PATCH", `/api/admin/tasks/${m!.id}`, { assignee_id: id.admin })).status).toBe(400);
    expect((await staff.req("PATCH", `/api/admin/tasks/${m!.id}`, { status: "in_progress" })).status).toBe(200);
  });
  it("can't make an admin through the site, or change an admin's account", async () => {
    expect((await admin.req("POST", "/api/admin/staff", { name: "x", email: mail("x"), permissions: [], role: "admin" })).status).toBe(400);
    expect((await admin.req("PATCH", `/api/admin/staff/${id.admin}`, { active: false })).status).toBe(404);
    expect((await admin.req("POST", `/api/admin/staff/${id.admin}/reset-password`, {})).status).toBe(404);
  });
});

describe("18. Authentication bypass", () => {
  it("ignores forged cookies, headers and odd paths", async () => {
    for (const v of ["1", "admin", "' or 1=1--", "a".repeat(43)]) { const c = new Client(); c.cookie = `rf_session=${v}`; expect((await c.req("GET", "/api/admin/staff")).status).toBe(401); }
    expect((await anon.req("GET", "/api/admin/staff", undefined, { "x-forwarded-for": "127.0.0.1", "x-user-role": "admin", "x-original-url": "/api/config" })).status).toBe(401);
    for (const p of ["/api//admin/staff", "/api/admin/staff/", "/API/admin/staff", "/api/%61dmin/staff", "/api/shop/../admin/staff", "/api/config;/admin/staff"]) { const r = await anon.req("GET", p); expect(r.text, p).not.toContain(mail("admin")); }
  });
  it("slows down password guessing and says the same thing for unknown emails", async () => {
    const c = new Client(), codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await c.req("POST", "/api/auth/login", { email: mail("admin"), password: `guess ${i}` })).status);
    expect(codes.slice(0, 8)).toEqual(Array(8).fill(401)); expect(codes.slice(8)).toEqual([429, 429]);
    const a = await c.req("POST", "/api/auth/login", { email: mail("shopper"), password: "wrong" }), b = await c.req("POST", "/api/auth/login", { email: mail("nobody"), password: "wrong" });
    expect(a.text).toBe(b.text);
  });
  it("shuts out turned-off accounts at once, and holds temporary passwords at the change screen", async () => {
    expect((await new Client().req("POST", "/api/auth/login", { email: mail("off"), password: PW })).status).toBe(401);
    const made = await admin.req("POST", "/api/admin/staff", { name: "New", email: mail("new"), permissions: ["inventory"] }), c = new Client();
    await c.login("new", made.json.password);
    expect((await c.req("GET", "/api/admin/products")).status).toBe(403);
    expect((await c.req("POST", "/api/auth/password", { current: made.json.password, password: PW })).status).toBe(200); expect((await c.req("GET", "/api/admin/products")).status).toBe(200);
    await admin.req("PATCH", `/api/admin/staff/${made.json.id}`, { active: false }); expect((await c.req("GET", "/api/admin/products")).status).toBe(401);
  });
  it("uses each reset link once", async () => {
    const token = `reset-token-${TAG}`;
    await sql`insert into password_resets values (${sha256(token)}, ${id.other!}, now() + interval '5 minutes')`;
    expect((await anon.req("POST", "/api/auth/reset", { token, password: "fresh password 1" })).status).toBe(200); expect((await anon.req("POST", "/api/auth/reset", { token, password: "fresh password 2" })).status).toBe(400);
    await sql`insert into password_resets values (${sha256(`${token}old`)}, ${id.other!}, now() - interval '1 minute')`;
    expect((await anon.req("POST", "/api/auth/reset", { token: `${token}old`, password: "fresh password 3" })).status).toBe(400);
  });
});

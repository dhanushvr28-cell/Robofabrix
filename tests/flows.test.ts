// Walks through what customers, technicians and admins really do, and tries to step outside it. Same rules as security.test.ts: local database only.
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "../scripts/_db.ts";
import { hashPassword } from "../src/worker/crypto.ts";
import { registry } from "../src/worker/core.ts";
import "../src/worker/index.ts";

const BASE = "http://localhost:8787", PW = "correct horse battery", TAG = `flow${Date.now()}`, mail = (n: string) => `${TAG}-${n}@example.com`;
class Client {
  cookie = "";
  async req(method: string, path: string, data?: unknown) {
    const r = await fetch(`${BASE}/api${path}`, { method, headers: { origin: BASE, ...(this.cookie ? { cookie: this.cookie } : {}), ...(data !== undefined ? { "content-type": "application/json" } : {}) }, body: data === undefined ? undefined : JSON.stringify(data) });
    const set = r.headers.get("set-cookie"); if (set) this.cookie = set.split(";")[0]!;
    const text = await r.text(); let json: any; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, text, json };
  }
  get = (p: string) => this.req("GET", p); post = (p: string, d: unknown = {}) => this.req("POST", p, d); patch = (p: string, d: unknown) => this.req("PATCH", p, d);
}
const admin = new Client(), tech = new Client(), tech2 = new Client(), office = new Client(), shopper = new Client(), other = new Client(), anon = new Client(), id: Record<string, number> = {};
let pid = 0, slug = "", before: Record<string, unknown>;
const GSTIN = "33ABCDE1234F1Z5", UPI = "robofabrix@okbank";
const place = async (mode: string, over: object = {}, c = shopper) => c.post("/account/orders", { name: "Flow", phone: "9000000000", address: "1 Road", city: "Salem", state: "Tamil Nadu", pincode: "636001", gstin: "", payment_mode: mode, items: [{ product_id: pid, qty: 1 }], ...over });
const bill = async (b: number) => (await admin.get(`/admin/bills/${b}`)).json, stock = async () => (await sql`select stock from products where id = ${pid}`)[0]!.stock as number, price = async () => (await sql`select price_paise from products where id = ${pid}`)[0]!.price_paise as number;

beforeAll(async () => {
  const hash = await hashPassword(PW);
  for (const [n, role, perms] of [["admin", "admin", []], ["tech", "technician", []], ["tech2", "technician", []], ["office", "employee", ["support"]], ["shopper", "customer", []], ["other", "customer", []]] as const)
    id[n] = (await sql`insert into users (email, name, role, permissions, password_hash) values (${mail(n)}, ${`${TAG} ${n}`}, ${role}, ${sql.json([...perms])}, ${hash}) returning id`)[0]!.id;
  await sql`delete from rate_limits`; await sql`delete from secrets`;
  for (const [c, n] of [[admin, "admin"], [tech, "tech"], [tech2, "tech2"], [office, "office"], [shopper, "shopper"], [other, "other"]] as const) expect((await c.post("/auth/login", { email: mail(n), password: PW })).status).toBe(200);
  [before] = (await sql`select * from settings`) as unknown as [Record<string, unknown>];
  expect((await admin.patch("/admin/settings", { gstin: "", state: "Tamil Nadu", ship_to: "all", cod_on: true, cod_limit_paise: 0, upi_on: true, upi_id: UPI, upi_name: "Robofabrix", bank_on: true, bank_holder: "Robofabrix", bank_account: "123456789012", bank_ifsc: "ABCD0123456", online_on: true })).status).toBe(200);
  pid = (await admin.post("/admin/products", { name: `${TAG} part`, sku: TAG, category: "Motors", price_paise: 250000, mrp_paise: 300000, cost_paise: 100000, stock: 50 })).json.id;
  slug = (await sql`select slug from products where id = ${pid}`)[0]!.slug;
});
beforeEach(() => sql`delete from rate_limits`);
afterAll(async () => {
  const { id: _, info, ...old } = before; await sql`update settings set ${sql({ ...old, info: sql.json(info as object) } as unknown as Record<string, string>)}`;
  await sql`delete from secrets`; await sql`delete from bills where user_id in ${sql(Object.values(id))} or customer_name = ${TAG}`; await sql`delete from products where sku like ${`${TAG}%`}`; await sql`delete from users where email like ${`${TAG}%`}`; await sql.end();
});

describe("who can open what", () => {
  const url = (p: string) => p.replace(":slug", "x").replace(":id", "1");
  it("keeps technicians out of everything that isn't theirs", async () => { for (const r of registry.filter((r) => !["public", "user", "staff", "tech"].includes(r.access))) expect((await tech.req(r.method.toUpperCase(), url(r.path), r.method === "get" ? undefined : {})).status, r.path).toBe(403); });
  it("keeps customers, employees and strangers out of the technician workspace", async () => { for (const r of registry.filter((r) => r.access === "tech")) { for (const c of [shopper, office]) expect((await c.req(r.method.toUpperCase(), url(r.path), r.method === "get" ? undefined : {})).status, r.path).toBe(403); expect((await anon.req(r.method.toUpperCase(), url(r.path), r.method === "get" ? undefined : {})).status).toBe(401); } });
  it("never shows a technician purchase costs or bank details", async () => { for (const p of ["/tech/products", "/tech/checks", "/admin/search?q=part", "/admin/dashboard", "/config"]) expect((await tech.get(p)).text, p).not.toMatch(/cost_paise|123456789012|ABCD0123456/); });
  it("lets an admin add a technician, who must choose a new password first", async () => {
    const r = await admin.post("/admin/staff", { name: "New Tech", email: mail("new"), role: "technician" }); expect(r.status).toBe(201);
    const c = new Client(); await c.post("/auth/login", { email: mail("new"), password: r.json.password });
    expect((await c.get("/tech/summary")).status).toBe(403);
    expect((await c.post("/auth/password", { current: r.json.password, password: "a brand new password" })).status).toBe(200);
    expect((await c.get("/tech/summary")).status).toBe(200);
    expect((await admin.post("/admin/staff", { name: "X", email: mail("x"), role: "admin" })).status).toBe(400);
  });
});

describe("paying", () => {
  it("UPI: shows where to pay only to the buyer, and only an admin can confirm the money", async () => {
    const o = (await place("upi")).json; const v = (await shopper.get(`/account/orders/${o.id}`)).json;
    expect(v.pay_to).toEqual({ upi_id: UPI, upi_name: "Robofabrix" });
    expect((await other.get(`/account/orders/${o.id}`)).status).toBe(404);
    expect((await anon.get("/config")).text).not.toContain(UPI);
    expect((await other.post(`/account/orders/${o.id}/reference`, { reference: "412345678901" })).status).toBe(409);
    expect((await shopper.post(`/account/orders/${o.id}/reference`, { reference: "412345678901" })).status).toBe(200);
    expect((await bill(o.id)).payment_status).toBe("unpaid");
    expect((await shopper.post(`/account/orders/${o.id}/cancel`)).status).toBe(409); // money may be on its way
    expect((await admin.get("/admin/bills?payment=check")).json.items.map((b: any) => b.id)).toContain(o.id);
    expect((await admin.patch(`/admin/bills/${o.id}`, { reject_reference: true })).status).toBe(200);
    expect((await shopper.get(`/account/orders/${o.id}`)).json.payment_ref).toBe("");
    await shopper.post(`/account/orders/${o.id}/reference`, { reference: "412345678902" });
    expect((await admin.patch(`/admin/bills/${o.id}`, { payment_status: "paid", status: "confirmed" })).status).toBe(200);
    const done = (await shopper.get(`/account/orders/${o.id}`)).json; expect(done.payment_status).toBe("paid"); expect(done.pay_to).toBeNull();
    expect((await shopper.post(`/account/orders/${o.id}/reference`, { reference: "412345678903" })).status).toBe(409);
  });
  it("bank transfer: gives the account on the order, and flags a reference used twice", async () => {
    const a = (await place("bank_transfer")).json, b = (await place("bank_transfer")).json;
    expect((await shopper.get(`/account/orders/${a.id}`)).json.pay_to.bank_account).toBe("123456789012");
    for (const o of [a, b]) await shopper.post(`/account/orders/${o.id}/reference`, { reference: "NEFT000111" });
    expect((await bill(b.id)).same_ref).toBe(a.number);
  });
  it("refuses ways to pay that are off, over the limit or not set up", async () => {
    expect((await place("razorpay")).status).toBe(400);
    await admin.patch("/admin/settings", { cod_limit_paise: 100000 }); expect((await place("cod")).status).toBe(400);
    await admin.patch("/admin/settings", { cod_limit_paise: 0, cod_on: false }); expect((await place("cod")).status).toBe(400);
    await admin.patch("/admin/settings", { cod_on: true }); expect((await place("cod")).status).toBe(201);
    expect((await admin.patch("/admin/settings", { cod_on: false, upi_on: false, bank_on: false, online_on: false })).status).toBe(400);
  });
  it("lets a customer change how they pay until the money is sent", async () => {
    const o = (await place("cod")).json; expect((await shopper.post(`/account/orders/${o.id}/mode`, { payment_mode: "upi" })).status).toBe(200);
    await shopper.post(`/account/orders/${o.id}/reference`, { reference: "UPI9988776" }); expect((await shopper.post(`/account/orders/${o.id}/mode`, { payment_mode: "cod" })).status).toBe(409);
  });
  it("Razorpay: keys typed in Settings are encrypted, never shown, and make online payment work end to end", async () => {
    expect((await admin.patch("/admin/integrations", { razorpay_key_id: "nonsense" })).status).toBe(400);
    expect((await admin.patch("/admin/integrations", { razorpay_key_id: "rzp_test_ABCDEF123456", razorpay_key_secret: "wrong0secret", razorpay_webhook_secret: "hook-secret-1" })).status).toBe(200);
    expect((await sql`select value from secrets where name = 'razorpay_key_secret'`)[0]!.value).not.toContain("wrong0secret");
    for (const p of ["/admin/integrations", "/admin/settings", "/admin/audit"]) expect((await admin.get(p)).text).not.toContain("wrong0secret");
    await admin.patch("/admin/integrations", { razorpay_key_secret: "goodsecret123" });
    expect((await admin.post("/admin/integrations/test", { what: "razorpay" })).json.message).toContain("test mode");
    expect((await anon.get("/config")).json.card_payments).toBe(true);
    const twice = (await place("razorpay")).json, taps = await Promise.all([1, 2].map(() => shopper.post(`/account/orders/${twice.id}/pay`)));
    expect(taps[0]!.json.order_id).toBe(taps[1]!.json.order_id); // two taps, one payment
    const o = (await place("razorpay")).json, p1 = await shopper.post(`/account/orders/${o.id}/pay`);
    const pay = `pay_${TAG}`, sign = (k: string, s: string) => createHmac("sha256", k).update(s).digest("hex"), body = { razorpay_payment_id: pay, razorpay_order_id: p1.json.order_id, razorpay_signature: sign("goodsecret123", `${p1.json.order_id}|${pay}`) };
    expect((await shopper.post(`/account/orders/${o.id}/verify`, { ...body, razorpay_signature: "0".repeat(64) })).status).toBe(400);
    const ok = await shopper.post(`/account/orders/${o.id}/verify`, body); expect([ok.status, ok.json.paid]).toEqual([200, true]);
    const was = await stock(); // refund sends the money back and the part returns to stock
    expect((await admin.patch(`/admin/bills/${o.id}`, { payment_status: "unpaid" })).status).toBe(409);
    expect((await admin.patch(`/admin/bills/${o.id}`, { status: "refunded" })).status).toBe(200);
    expect((await bill(o.id)).refund_id).toMatch(/^rfnd_/); expect(await stock()).toBe(was + 1);
    expect((await admin.patch(`/admin/bills/${o.id}`, { status: "refunded" })).status).toBe(409); // never twice
  });
  it("Razorpay: a payment that lands after a cancellation can still be refunded", async () => {
    const o = (await place("razorpay")).json, p = (await shopper.post(`/account/orders/${o.id}/pay`)).json; await shopper.post(`/account/orders/${o.id}/cancel`);
    const raw = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: `pay_L${TAG}`, order_id: p.order_id, amount: p.amount, currency: "INR" } } } });
    const hook = (secret: string) => fetch(`${BASE}/api/webhooks/razorpay`, { method: "POST", headers: { "x-razorpay-signature": createHmac("sha256", secret).update(raw).digest("hex") }, body: raw });
    expect((await hook("someone-else")).status).toBe(401); expect((await hook("hook-secret-1")).status).toBe(200);
    const b = await bill(o.id); expect([b.status, b.payment_status]).toEqual(["cancelled", "paid"]);
    const was = await stock(); expect((await admin.patch(`/admin/bills/${o.id}`, { status: "refunded", refunded_by_hand: true })).status).toBe(200); expect(await stock()).toBe(was);
  });
});

describe("GST and delivery area", () => {
  it("charges and records no GST until there's a GSTIN, then splits it out", async () => {
    const a = (await place("cod", { gstin: GSTIN })).json, x = await bill(a.id); expect([x.tax_paise, x.seller_gstin, x.gstin]).toEqual([0, "", ""]);
    const q = (await admin.post("/admin/bills", { kind: "quotation", channel: "ecommerce", customer_type: "b2c", customer_name: TAG, items: [{ product_id: pid, qty: 1, unit_price_paise: 118000 }] })).json;
    expect((await admin.patch("/admin/settings", { gstin: "29ABCDE1234F1Z5" })).status).toBe(400); // another state's number
    expect((await admin.patch("/admin/settings", { gstin: GSTIN })).status).toBe(200);
    const b = (await place("cod")).json, y = await bill(b.id); expect([y.tax_paise, y.seller_gstin, y.total_paise]).toEqual([38136, GSTIN, 250000]);
    await admin.post(`/admin/bills/${q.id}/invoice`); const z = await bill(q.id); expect([z.tax_paise, z.seller_gstin]).toEqual([18000, GSTIN]);
    expect((await bill(a.id)).tax_paise).toBe(0); // old bills stay as they were
    await admin.patch("/admin/settings", { gstin: "" });
  });
  it("can hold deliveries to one state", async () => { await admin.patch("/admin/settings", { ship_to: "state" }); expect((await place("cod", { state: "Kerala" })).status).toBe(400); expect((await place("cod")).status).toBe(201); await admin.patch("/admin/settings", { ship_to: "all" }); expect((await place("cod", { state: "Kerala" })).status).toBe(201); expect((await place("cod", { state: "Atlantis" })).status).toBe(400); });
});

describe("technicians", () => {
  it("find a wrong price, but only an admin's approval changes it, and the log names both", async () => {
    const r = await tech.post("/tech/checks", { kind: "price", product_id: pid, found: 270000, proposed: 260000, source: "Market shop" }); expect(r.json.status).toBe("pending"); expect(await price()).toBe(250000);
    expect((await tech2.post("/tech/checks", { kind: "price", product_id: pid, found: 1, proposed: 1, source: "x" })).status).toBe(409);
    expect((await tech.post(`/admin/checks/${r.json.id}/decide`, { approve: true })).status).toBe(403);
    const both = await Promise.all([1, 2].map(() => admin.post(`/admin/checks/${r.json.id}/decide`, { approve: true }))); expect(both.map((b) => b.status).sort()).toEqual([200, 409]);
    expect(await price()).toBe(260000);
    const log = (await admin.get(`/admin/audit?person=${id.tech}`)).json.items[0]; expect([log.by, log.role, log.detail.source]).toEqual([`${TAG} tech`, "technician", "Market shop"]);
    expect((await admin.get(`/admin/audit?person=${id.admin}`)).json.items[0].detail.asked_by).toBe(`${TAG} tech`);
  });
  it("count stock without losing what sells in between", async () => {
    const was = await stock(); expect((await tech.post("/tech/checks", { kind: "stock", product_id: pid, found: was })).json.status).toBe("ok");
    expect((await tech.post("/tech/checks", { kind: "stock", product_id: pid, found: was - 3 })).status).toBe(400); // must say why
    const r = (await tech.post("/tech/checks", { kind: "stock", product_id: pid, found: was - 3, note: "Three broken" })).json; expect(await stock()).toBe(was);
    await place("cod"); await admin.post(`/admin/checks/${r.id}/decide`, { approve: true }); expect(await stock()).toBe(was - 4);
  });
  it("have a turned-down request explained to them", async () => { const r = (await tech.post("/tech/checks", { kind: "restock", product_id: pid, found: 20 })).json; expect((await admin.post(`/admin/checks/${r.id}/decide`, { approve: false })).status).toBe(400); await admin.post(`/admin/checks/${r.id}/decide`, { approve: false, note: "Already ordered" }); expect((await tech.get("/tech/checks")).json.find((k: any) => k.id === r.id).decision_note).toBe("Already ordered"); });
  it("pack, send and deliver in order, and must collect the cash", async () => {
    const o = (await place("cod")).json, step = (d: object) => tech.post(`/tech/orders/${o.id}/step`, d); expect((await step({ to: "packed" })).status).toBe(409); // not confirmed yet
    await admin.patch(`/admin/bills/${o.id}`, { status: "confirmed" }); expect((await step({ to: "delivered" })).status).toBe(409);
    expect((await step({ to: "packed" })).status).toBe(200); expect((await step({ to: "shipped" })).status).toBe(400); expect((await step({ to: "shipped", courier: "ST Courier", tracking: "ST123" })).status).toBe(200);
    expect((await shopper.get(`/account/orders/${o.id}`)).json.tracking).toBe("ST123");
    expect((await step({ to: "delivered" })).status).toBe(400); expect((await step({ to: "delivered", cash_collected: true })).status).toBe(200);
    const b = await bill(o.id); expect([b.status, b.payment_status]).toEqual(["delivered", "paid"]); expect(b.events.at(-1).by).toBe(`${TAG} tech`);
  });
  it("can't send an order that hasn't been paid for", async () => { const o = (await place("upi")).json; await admin.patch(`/admin/bills/${o.id}`, { status: "confirmed" }); await tech.post(`/tech/orders/${o.id}/step`, { to: "packed" }); expect((await tech.post(`/tech/orders/${o.id}/step`, { to: "shipped", courier: "X" })).status).toBe(409); });
});

describe("support", () => {
  it("goes from the customer to a technician to an admin and back, and staff notes stay private", async () => {
    const t = (await shopper.post("/account/tickets", { kind: "order", subject: "Late parcel", message: "Where is it?" })).json;
    expect((await other.get(`/account/tickets/${t.id}`)).status).toBe(404); expect((await other.post(`/account/tickets/${t.id}/reply`, { message: "x" })).status).toBe(409);
    expect((await tech.post(`/admin/support/${t.id}/reply`, { message: "x" })).status).toBe(403); expect((await tech.patch(`/admin/support/${t.id}`, { status: "closed" })).status).toBe(403);
    await tech.post(`/tech/tickets/${t.id}/note`, { message: "SECRET-NOTE" }); expect((await tech.post(`/tech/tickets/${t.id}/escalate`, { admin_id: id.office, message: "x" })).status).toBe(400);
    expect((await tech.post(`/tech/tickets/${t.id}/escalate`, { admin_id: id.admin, message: "SECRET-HANDOVER" })).status).toBe(200);
    const full = (await admin.get(`/admin/support/${t.id}`)).json; expect([full.status, full.admin_id, full.technician_id]).toEqual(["with_admin", id.admin, id.tech]);
    await admin.post(`/admin/support/${t.id}/reply`, { message: "It arrives tomorrow" });
    const seen = await shopper.get(`/account/tickets/${t.id}`); expect(seen.text).not.toContain("SECRET"); expect(seen.json.messages.at(-1).body).toBe("It arrives tomorrow"); expect(seen.json.status).toBe("waiting");
    await shopper.post(`/account/tickets/${t.id}/reply`, { message: "Thanks" }); expect((await admin.get(`/admin/support/${t.id}`)).json.status).toBe("with_admin");
    expect((await shopper.post(`/account/tickets/${t.id}/close`)).status).toBe(200); expect((await shopper.post(`/account/tickets/${t.id}/reply`, { message: "x" })).status).toBe(409);
  });
  it("can't attach someone else's order", async () => { const o = (await place("cod")).json; expect((await other.post("/account/tickets", { kind: "order", subject: "x", message: "x", order_id: o.id })).status).toBe(404); });
  it("a repair needs an admin's approval, and only its own technician moves it", async () => {
    const t = (await shopper.post("/account/tickets", { kind: "repair", subject: "Motor", message: "Stopped" })).json, go = (c: Client, step: string) => c.post(`/tech/tickets/${t.id}/repair`, { step });
    expect((await go(tech, "received")).status).toBe(404); expect((await admin.patch(`/admin/support/${t.id}`, { repair: "approved" })).status).toBe(400); expect((await admin.patch(`/admin/support/${t.id}`, { repair: "approved", technician_id: id.tech })).status).toBe(200);
    expect((await go(tech2, "received")).status).toBe(404); expect((await go(tech, "received")).status).toBe(200); expect((await go(tech, "received")).status).toBe(409); expect((await go(tech, "testing")).status).toBe(200);
    expect((await shopper.get(`/account/tickets/${t.id}`)).json.repair_status).toBe("testing");
  });
});

describe("reviews", () => {
  it("come only from people who received the part, and an admin can hide one", async () => {
    expect((await other.post("/account/reviews", { product_id: pid, stars: 1 })).status).toBe(403); expect((await shopper.post("/account/reviews", { product_id: pid, stars: 9 })).status).toBe(400);
    expect((await shopper.post("/account/reviews", { product_id: pid, stars: 4, body: "Good" })).status).toBe(201); await shopper.post("/account/reviews", { product_id: pid, stars: 5, body: "Better" });
    const r = (await anon.get(`/shop/products/${slug}/reviews`)).json; expect(r).toHaveLength(1); expect(r[0].stars).toBe(5); expect((await anon.get(`/shop/products/${slug}`)).json.stars).toBe(5);
    await admin.patch(`/admin/reviews/${r[0].id}`, { hidden: true }); expect((await anon.get(`/shop/products/${slug}/reviews`)).json).toHaveLength(0);
  });
});

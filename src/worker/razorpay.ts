import { z } from "zod";
import { fail, type Ctx, type Tx } from "./core.ts";
import { event } from "./billing.ts";
import { secrets } from "./vault.ts";

const API = "https://api.razorpay.com/v1";
export interface Keys { key: string; secret: string }

export async function razorpayKeys(c: Ctx): Promise<Keys | null> {
  const k = await secrets(c, "razorpay_key_id", "razorpay_key_secret");
  return k.razorpay_key_id && k.razorpay_key_secret ? { key: k.razorpay_key_id, secret: k.razorpay_key_secret } : null;
}
/** Every call gives up after 12 seconds, so a slow payment service can't hang the page. */
export async function razorpay(k: Keys, method: "GET" | "POST", path: string, data?: object): Promise<{ ok: boolean; status: number; json: unknown }> {
  try {
    const r = await fetch(`${API}${path}`, { method, signal: AbortSignal.timeout(12_000), headers: { Authorization: `Basic ${btoa(`${k.key}:${k.secret}`)}`, ...(data ? { "Content-Type": "application/json" } : {}) }, body: data ? JSON.stringify(data) : undefined });
    return { ok: r.ok, status: r.status, json: await r.json().catch(() => null) };
  } catch (e) { console.error("Razorpay didn't answer", (e as Error).message); return { ok: false, status: 0, json: null }; }
}
export const reason = (json: unknown) => z.object({ error: z.object({ description: z.string() }) }).safeParse(json).data?.error.description ?? "";

const Payment = z.object({ id: z.string(), order_id: z.string().nullable(), amount: z.number(), currency: z.string(), status: z.string() });
/** Asks Razorpay about a payment. One the bank has approved but not yet taken is captured here, so nobody waits. */
export async function capturedPayment(k: Keys, id: string, orderId: string) {
  let p = Payment.safeParse((await razorpay(k, "GET", `/payments/${id}`)).json).data;
  if (p?.status === "authorized" && p.order_id === orderId) p = Payment.safeParse((await razorpay(k, "POST", `/payments/${id}/capture`, { amount: p.amount, currency: p.currency })).json).data ?? p;
  return p?.status === "captured" && p.order_id === orderId ? p : null;
}

/** Records a captured payment once, whichever arrives first: the shopper's browser or Razorpay's webhook. */
export async function markPaid(tx: Tx, pay: { id: string; order_id: string | null; amount: number; currency: string }) {
  const [fresh] = await tx`insert into webhook_events (id) values (${pay.id}) on conflict do nothing returning id`;
  if (!fresh) return null;
  const [b] = await tx`update bills set payment_status = 'paid', paid_at = now(), payment_mode = 'razorpay', razorpay_payment_id = ${pay.id} where razorpay_order_id = ${pay.order_id} and total_paise = ${pay.amount} and payment_status = 'unpaid' and ${pay.currency} = 'INR' returning id, status, number, email, total_paise`;
  if (!b) { console.error("Payment did not match an unpaid order", pay.id); return null; }
  await event(tx, b.id, "paid", "Paid online", null);
  await tx`insert into audit_log (action, entity, entity_id, detail) values ('payment received', 'bill', ${String(b.id)}, ${tx.json({ number: b.number, payment: pay.id })})`;
  return b;
}

/** Sends a customer's money back through Razorpay. Returns the refund's id. */
export async function refund(c: Ctx, paymentId: string, number: string) {
  const k = await razorpayKeys(c);
  if (!k) fail(409, "The Razorpay keys aren't filled in, so the money can't be sent back from here. Refund it in Razorpay, then tick “I've already returned the money”.");
  const r = await razorpay(k, "POST", `/payments/${paymentId}/refund`, { speed: "normal", notes: { bill: number } });
  const id = z.object({ id: z.string() }).safeParse(r.json).data?.id;
  if (r.ok && id) return id;
  if (/fully refunded/i.test(reason(r.json))) return "already refunded";
  fail(502, `Razorpay didn't make the refund${reason(r.json) ? `: ${reason(r.json)}` : "."} Nothing was changed. Check your Razorpay dashboard before you try again.`);
}

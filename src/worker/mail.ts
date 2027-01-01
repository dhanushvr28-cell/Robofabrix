import nodemailer from "nodemailer";
import { fail, type Ctx } from "./core.ts";
import { secrets } from "./vault.ts";

/** Gmail's own mail server, always over an encrypted connection. The address is fixed here: no setting can point it elsewhere. */
export const gmail = (user: string, pass: string) => nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000, disableFileAccess: true, disableUrlAccess: true });

const safe = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** The same words as the plain text, in the shop's colours. Everything is escaped, so a customer's name can't carry markup. */
function page(text: string, code?: string) {
  const parts = text.split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px">${safe(p).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#000;font-weight:600">${u}</a>`).replace(/\n/g, "<br>")}</p>`);
  if (code) parts.splice(1, 0, `<p style="margin:0 0 20px;padding:16px;background:#f6b80f;border-radius:10px;font:700 32px/1.2 monospace;letter-spacing:8px;text-align:center;color:#000">${code}</p>`);
  return `<div style="background:#f6f1e6;padding:28px 14px"><div style="max-width:520px;margin:auto;background:#fff;border-radius:14px;padding:28px;font:16px/1.55 Arial,sans-serif;color:#1a1a1a"><p style="margin:0 0 20px;font-size:20px;font-weight:700">Robofabrix</p>${parts.join("")}</div></div>`;
}

/** Sends one email and throws if it couldn't be handed over. Returns false when no email account has been set up. */
export async function deliver(c: Ctx, to: string, subject: string, text: string, code?: string) {
  const k = await secrets(c, "gmail_address", "gmail_app_password", "resend_api_key", "mail_from"), html = page(text, code), plain = code ? text.replace(/\n\n/, `\n\n${code}\n\n`) : text;
  if (k.gmail_address && k.gmail_app_password) {
    const t = gmail(k.gmail_address, k.gmail_app_password);
    try { await t.sendMail({ from: { name: "Robofabrix", address: k.gmail_address }, to: { name: "", address: to }, subject, text: plain, html }); } finally { t.close(); }
    return true;
  }
  if (!k.resend_api_key || !k.mail_from) return false;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${k.resend_api_key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: k.mail_from, to, subject, text: plain, html }) });
  if (!r.ok) throw new Error(`Resend answered ${r.status}`);
  return true;
}
/** Sends an email the person is waiting for, so a failure is shown to them. */
export const deliverNow = (c: Ctx, to: string, subject: string, text: string, code?: string) => deliver(c, to, subject, text, code).catch((e: Error) => { console.error("Email failed", e.message); return fail(502, "We couldn't send the email. Check the address and try again in a minute."); });
/** Sends an email in the background. Without an email account it does nothing, and it never holds up or breaks an order. */
export function mail(c: Ctx, to: string, subject: string, text: string, code?: string) {
  if (to) later(c, deliver(c, to, subject, text, code).catch((e: Error) => console.error("Email failed", e.message)));
}
const waiting = new WeakMap<object, Promise<unknown>[]>();
/** Work that outlives the reply but still needs the database, so the connection waits for it. */
export function later(c: Ctx, job: Promise<unknown>) { const k = c.get("sql") as unknown as object; waiting.set(k, [...(waiting.get(k) ?? []), job]); }
export const settle = (sql: unknown) => Promise.allSettled(waiting.get(sql as object) ?? []);

export async function mailShop(c: Ctx, subject: string, text: string) { const [s] = await c.get("sql")`select email from settings`; mail(c, s!.email, subject, text); }
export const rupees = (paise: number) => `Rs. ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0 })}`;

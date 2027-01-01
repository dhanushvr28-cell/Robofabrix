import { z } from "zod";
import { audit, body, fail, limit, route } from "../core.ts";
import { razorpay, razorpayKeys, reason } from "../razorpay.ts";
import { deliver, gmail } from "../mail.ts";
import { filled, fromHost, seal, secrets, SECRET_NAMES, type SecretName } from "../vault.ts";

// The saved keys themselves are never sent back: only whether each is filled in, and its last four characters.
route("get", "/admin/integrations", "admin", async (c) => {
  const rows = await c.get("sql")`select name, hint, updated_at from secrets`;
  return c.json({
    keys: Object.fromEntries(SECRET_NAMES.map((n) => { const r = rows.find((x) => x.name === n); return [n, { hint: r ? r.hint : fromHost(c, n) ? "set at the host" : "", updated_at: r?.updated_at ?? null }]; })),
    webhook: `${c.env.APP_URL}/api/webhooks/razorpay`, can_save: (c.env.SETTINGS_KEY ?? "").length >= 24,
  });
});

const key = (r: RegExp, say: string) => z.string().trim().max(300).regex(r, say);
const Keys = z.strictObject({
  razorpay_key_id: key(/^(rzp_(test|live)_[A-Za-z0-9]{6,40})?$/, "A Razorpay key id starts with rzp_live_ or rzp_test_"), razorpay_key_secret: key(/^([A-Za-z0-9]{10,80})?$/, "Copy the key secret exactly, with no spaces"),
  razorpay_webhook_secret: key(/^(\S{8,120})?$/, "Use 8 or more characters with no spaces"),
  gmail_address: z.string().trim().toLowerCase().max(200).regex(/^([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})?$/, "Enter your Gmail address"), gmail_app_password: z.string().max(40).transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^([a-z]{16})?$/i, "An app password has 16 letters. Your normal Gmail password won't work here.")),
  resend_api_key: key(/^(re_[A-Za-z0-9_]{8,100})?$/, "A Resend key starts with re_"), mail_from: key(/^([^<>\r\n]{1,80}<[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+>|[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)?$/, "Use a form such as Robofabrix <orders@yourdomain.in>"),
}).partial();

route("patch", "/admin/integrations", "admin", async (c) => {
  const b = await body(c, Keys), sql = c.get("sql"), names = Object.keys(b) as SecretName[];
  if (!names.length) fail(400, "Nothing to change.");
  // Codes lock people out if they never arrive, so a Gmail account is saved only after Gmail has accepted it.
  if (b.gmail_address || b.gmail_app_password) {
    await limit(sql, `gmail:${c.get("user")!.id}`, 15, 3600);
    const had = await secrets(c, "gmail_address", "gmail_app_password"), user = b.gmail_address || had.gmail_address, pass = b.gmail_app_password || had.gmail_app_password;
    if (!user || !pass) fail(400, "Fill in both the Gmail address and the app password.");
    const t = gmail(user, pass);
    try { await t.verify(); } catch (e) {
      console.error("Gmail check failed", (e as { code?: string }).code);
      fail(400, (e as { code?: string }).code === "EAUTH" ? "Gmail didn't accept that. Use the 16-letter app password made for this same Gmail address, not your normal password." : "Gmail didn't answer. Try again in a minute.");
    } finally { t.close(); }
  }
  await sql.begin(async (tx) => {
    for (const n of names) {
      const v = b[n]!;
      if (!v) { await tx`delete from secrets where name = ${n}`; continue; }
      const hint = n === "mail_from" || n === "gmail_address" ? v : n === "razorpay_key_id" ? `${v.slice(0, 9)}…${v.slice(-4)}` : `…${v.slice(-4)}`;
      await tx`insert into secrets (name, value, hint, updated_by) values (${n}, ${seal(c, v)}, ${hint}, ${c.get("user")!.id}) on conflict (name) do update set value = excluded.value, hint = excluded.hint, updated_by = excluded.updated_by, updated_at = now()`;
    }
    // A payment started with the old key can't be finished with a new one, so unpaid orders start a fresh one.
    if (b.razorpay_key_id !== undefined) await tx`update bills set razorpay_order_id = null where payment_status = 'unpaid' and razorpay_payment_id is null and razorpay_order_id is not null`;
    await audit(c, tx, "changed", "service keys", "", { keys: names.join(", ").replaceAll("_", " ") });
  });
  return c.json({ ok: true });
});

route("post", "/admin/integrations/test", "admin", async (c) => {
  const b = await body(c, z.strictObject({ what: z.enum(["razorpay", "mail"]) }));
  await limit(c.get("sql"), `test:${c.get("user")!.id}`, 20, 3600);
  if (b.what === "mail") {
    if (!(await filled(c)).mail) fail(400, "Set up an email account first.");
    await deliver(c, c.get("user")!.email, "Test email from your shop", "Email is working.\n\nCustomers, technicians and admins now get codes for signing up and changing passwords, and customers get order updates.").catch((e: Error) => { console.error("Test email failed", e.message); fail(502, "The email couldn't be sent. Save the account again, or try in a minute."); });
    return c.json({ message: `Sent a test email to ${c.get("user")!.email}. Check your spam folder too.` });
  }
  const k = await razorpayKeys(c);
  if (!k) fail(400, "Fill in the key id and the key secret first.");
  const r = await razorpay(k, "GET", "/orders?count=1");
  if (!r.ok) fail(400, r.status === 401 ? "Razorpay says the key id and secret don't match. Copy both again." : `Razorpay didn't accept the keys. ${reason(r.json)}`.trim());
  return c.json({ message: k.key.startsWith("rzp_test_") ? "Connected in test mode. No real money moves until you save your live keys." : "Connected. Customers can pay online now." });
});

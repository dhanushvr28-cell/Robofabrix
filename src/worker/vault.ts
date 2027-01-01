import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { fail, type Ctx } from "./core.ts";

/** Keys for outside services. The admin types them into Settings. They can also be set where the site is hosted. */
export const SECRET_NAMES = ["razorpay_key_id", "razorpay_key_secret", "razorpay_webhook_secret", "gmail_address", "gmail_app_password", "resend_api_key", "mail_from"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

const ENV = { razorpay_key_id: "RAZORPAY_KEY_ID", razorpay_key_secret: "RAZORPAY_KEY_SECRET", razorpay_webhook_secret: "RAZORPAY_WEBHOOK_SECRET", gmail_address: "GMAIL_ADDRESS", gmail_app_password: "GMAIL_APP_PASSWORD", resend_api_key: "RESEND_API_KEY", mail_from: "MAIL_FROM" } as const;
export const fromHost = (c: Ctx, n: SecretName) => c.env[ENV[n]] || "";

function lock(c: Ctx) {
  const k = c.env.SETTINGS_KEY;
  if (!k || k.length < 24) fail(503, "Keys can't be saved yet. Add SETTINGS_KEY, a long random text, where the site is hosted.");
  return createHash("sha256").update(k).digest();
}
export function seal(c: Ctx, text: string) {
  const iv = randomBytes(12), x = createCipheriv("aes-256-gcm", lock(c), iv), body = Buffer.concat([x.update(text, "utf8"), x.final()]);
  return Buffer.concat([iv, x.getAuthTag(), body]).toString("base64");
}
function open(c: Ctx, sealed: string) {
  const b = Buffer.from(sealed, "base64"), x = createDecipheriv("aes-256-gcm", lock(c), b.subarray(0, 12));
  x.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([x.update(b.subarray(28)), x.final()]).toString("utf8");
}

/** Reads the keys a request needs. A key typed in Settings wins over one set at the host. */
export async function secrets<N extends SecretName>(c: Ctx, ...names: N[]): Promise<Record<N, string>> {
  const rows = await c.get("sql")`select name, value from secrets where name in ${c.get("sql")(names as string[])}`;
  return Object.fromEntries(names.map((n) => {
    const row = rows.find((r) => r.name === n);
    try { return [n, row ? open(c, row.value) : fromHost(c, n)]; } catch { console.error("A saved key couldn't be opened", n); return [n, fromHost(c, n)]; }
  })) as Record<N, string>;
}
/** Which keys are filled in, without opening them. */
export async function filled(c: Ctx) {
  const rows = await c.get("sql")`select name from secrets`, has = (n: SecretName) => !!fromHost(c, n) || rows.some((r) => r.name === n);
  return { razorpay: has("razorpay_key_id") && has("razorpay_key_secret"), mail: (has("gmail_address") && has("gmail_app_password")) || (has("resend_api_key") && has("mail_from")) };
}

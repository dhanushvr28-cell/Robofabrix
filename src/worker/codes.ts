import { randomInt } from "node:crypto";
import { fail, ip, limit, type Ctx } from "./core.ts";
import { sha256 } from "./crypto.ts";
import { deliverNow, mail } from "./mail.ts";

export type Purpose = "signup" | "password" | "forgot" | "verify";
const MINUTES = 10, TRIES = 5;
const WORDS: Record<Purpose, [subject: string, why: string]> = {
  signup: ["Confirm your email", "Enter this code to create your Robofabrix account."],
  password: ["Confirm your new password", "Enter this code to change your Robofabrix password. Your old password keeps working until you do."],
  forgot: ["Reset your password", "Enter this code to choose a new Robofabrix password."],
  verify: ["Confirm your email", "Enter this code to confirm the email address on your Robofabrix account."],
};
// The server's own key goes into the hash, so a copy of the database alone can't be used to work out a six-digit code.
const scramble = (c: Ctx, email: string, purpose: Purpose, code: string) => sha256(`${c.env.SETTINGS_KEY ?? ""}:${purpose}:${email}:${code}`);

/** Sends a new code, which replaces any earlier one. With "quietly", nothing tells the caller whether it was sent. */
export async function sendCode(c: Ctx, email: string, purpose: Purpose, quietly = false) {
  const sql = c.get("sql"), code = String(randomInt(1_000_000)).padStart(6, "0"), [subject, why] = WORDS[purpose];
  await limit(sql, `code:${ip(c)}`, 20, 3600);
  await limit(sql, `code:${purpose}:${email}`, 5, 3600);
  await sql`insert into email_codes (email, purpose, code_hash, expires_at) values (${email}, ${purpose}, ${scramble(c, email, purpose, code)}, now() + make_interval(mins => ${MINUTES}))
    on conflict (email, purpose) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`;
  const text = `${why}\n\nThe code works for ${MINUTES} minutes. Nobody from Robofabrix will ever ask you for it.\n\nIf you didn't ask for this, you can ignore this email.`;
  if (quietly) mail(c, email, `${code} is your code: ${subject}`, text, code); else await deliverNow(c, email, `${code} is your code: ${subject}`, text, code);
}

/** Uses up a code, or stops with an error. Five wrong tries cancel it. */
export async function useCode(c: Ctx, email: string, purpose: Purpose, code: string) {
  const sql = c.get("sql"), hash = scramble(c, email, purpose, code);
  const [hit] = await sql`delete from email_codes where email = ${email} and purpose = ${purpose} and code_hash = ${hash} and expires_at > now() and attempts < ${TRIES} returning 1`;
  if (hit) return;
  const [left] = await sql`update email_codes set attempts = attempts + 1 where email = ${email} and purpose = ${purpose} and expires_at > now() and attempts < ${TRIES} returning attempts`;
  fail(400, left && left.attempts < TRIES ? "That code isn't right. Check the newest email and try again." : "That code has expired or was tried too often. Ask for a new one.");
}
/** r***x@gmail.com */
export const masked = (email: string) => email.replace(/^(.)(.*?)(.?)@/, (_, a: string, b: string, z: string) => `${a}${b ? "***" : ""}${z}@`);

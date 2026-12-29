// Stops a deploy while wrangler.jsonc still holds the values for your own computer. "npm run deploy" runs this first.
import { readFileSync } from "node:fs";

const text = readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, "");
const value = (key: string) => text.match(new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`))?.[1] ?? "";
const fix: string[] = [], note: string[] = [];

if (!/^[0-9a-f]{32}$/i.test(text.match(/"binding"\s*:\s*"HYPERDRIVE"\s*,\s*"id"\s*:\s*"([^"]*)"/)?.[1] ?? ""))
  fix.push('Hyperdrive id: paste the id that "wrangler hyperdrive create" printed (README, "Put it live", step 3).');

let url: URL | undefined;
try { url = new URL(value("APP_URL")); } catch { /* reported below */ }
if (!url || url.protocol !== "https:" || url.origin !== value("APP_URL") || /^(localhost|127\.|\[)/.test(url.hostname))
  fix.push('APP_URL: set it to your site\'s address, for example "https://robofabrix.com", with no slash at the end (step 4).');

if (value("MAIL_FROM").includes("example.com")) note.push('MAIL_FROM is still the example address. "Forgot password" emails need your own (README, "Optional services").');

for (const n of note) console.log(`Note: ${n}`);
if (fix.length) {
  console.error(`\nNot ready to publish. Fix this in wrangler.jsonc:\n${fix.map((f) => `  - ${f}`).join("\n")}\n`);
  process.exit(1);
}
console.log("wrangler.jsonc is ready for the live site.");

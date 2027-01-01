// Runs the same server on Vercel that runs on Cloudflare. "npm run build:vercel" bundles this file into one function.
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { del, get, put } from "@vercel/blob";
import { waitUntil } from "@vercel/functions";
import { connect, type Bindings, type Sql } from "../worker/core.ts";
import worker from "../worker/index.ts";

const env = process.env, access = "private" as const;
const site = env.APP_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
/** Vercel's Neon and Supabase add-ons fill in one of these names by themselves. */
const database = env.DATABASE_URL || env.POSTGRES_URL || "";
/** Shared connection poolers don't keep prepared statements, so this turns them off. */
const connection = database && `${database}${database.includes("?") ? "&" : "?"}prepare=false`;
const reply = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

// Product photos and banner designs go to a private Vercel Blob store instead of Cloudflare R2. With no store connected, they go in the database, so uploads always work.
const hasStore = () => !!(env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID);
const table = async <T,>(job: (sql: Sql) => Promise<T>) => { const sql = connect(connection); try { return await job(sql); } finally { waitUntil(sql.end({ timeout: 5 })); } };
const MEDIA = {
  // Files saved in the database before a Blob store was connected are still found there.
  get: async (key: string) => {
    if (hasStore()) { const r = await get(key, { access }).catch(() => null); if (r?.stream) return { body: r.stream }; }
    const [m] = await table((sql) => sql`select body from media where key = ${key}`);
    return m ? { body: new Response(new Uint8Array(m.body as Buffer)).body } : null;
  },
  put: async (key: string, data: Uint8Array | ArrayBuffer) => { const bytes = Buffer.from(data as ArrayBuffer); if (hasStore()) await put(key, bytes, { access }); else await table((sql) => sql`insert into media (key, body) values (${key}, ${bytes})`); },
  delete: async (key: string) => { if (hasStore()) await del(key).catch(() => {}); await table((sql) => sql`delete from media where key = ${key}`); },
} as unknown as Bindings["MEDIA"];

const bindings = {
  HYPERDRIVE: { connectionString: connection },
  MEDIA, ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
  APP_URL: site, MAIL_FROM: env.MAIL_FROM, RESEND_API_KEY: env.RESEND_API_KEY,
  RAZORPAY_KEY_ID: env.RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET: env.RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: env.RAZORPAY_WEBHOOK_SECRET, SETTINGS_KEY: env.SETTINGS_KEY, GMAIL_ADDRESS: env.GMAIL_ADDRESS, GMAIL_APP_PASSWORD: env.GMAIL_APP_PASSWORD,
} as unknown as Bindings;
const context = { waitUntil, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;

async function handle(req: IncomingMessage): Promise<Response> {
  const one = (k: string) => { const v = req.headers[k]; return Array.isArray(v) ? v[0] : v; };
  const url = new URL(req.url ?? "/", `${one("x-forwarded-proto")?.split(",")[0] ?? "https"}://${one("x-forwarded-host") ?? one("host")}`);
  // config.json passes the address people asked for in rf_path. It never reaches the shop's own code.
  const asked = url.searchParams.get("rf_path");
  if (asked && url.pathname === "/api/server") url.pathname = asked;
  if (url.pathname === "/sitemap.xml") url.pathname = "/api/sitemap.xml"; // Vercel keeps the address the visitor asked for
  if (url.search.includes("rf_path=")) url.search = url.search.slice(1).split("&").filter((p) => !p.startsWith("rf_path=")).join("&");
  if (!database) return reply(503, "The shop's database isn't connected yet. Add DATABASE_URL in Vercel, then deploy again.");
  if (url.pathname === "/api/cron") {
    if (!env.CRON_SECRET || one("authorization") !== `Bearer ${env.CRON_SECRET}`) return reply(404, "Not found.");
    await worker.scheduled({} as ScheduledController, bindings);
    return Response.json({ ok: true });
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && k !== "cf-connecting-ip") headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  // Vercel sets x-real-ip itself, so a visitor can't fake it to dodge the limits on guessing passwords.
  headers.set("cf-connecting-ip", one("x-real-ip") ?? "local");
  // Vercel refuses requests over 4.5 MB before they get here, so holding one in memory is safe.
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks);
  return worker.fetch(new Request(url, { method: req.method, headers, body }), bindings, context);
}

export default async function server(req: IncomingMessage, res: ServerResponse) {
  let r: Response;
  try { r = await handle(req); } catch (e) { console.error(e); r = reply(500, "The server couldn't finish that. Try again."); }
  res.statusCode = r.status;
  r.headers.forEach((v, k) => { if (k !== "set-cookie") res.setHeader(k, v); });
  const cookies = r.headers.getSetCookie();
  if (cookies.length) res.setHeader("set-cookie", cookies);
  if (!r.body || req.method === "HEAD") { res.end(); return; }
  // Someone who closes the page half way through isn't a fault, and mustn't stop the server for everyone else.
  await pipeline(Readable.fromWeb(r.body as Parameters<typeof Readable.fromWeb>[0]), res).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ERR_STREAM_PREMATURE_CLOSE") console.error(e); });
}

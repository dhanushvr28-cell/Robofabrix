import postgres from "postgres";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { MODULES, type Module, type Role } from "../shared/constants.ts";

export interface Bindings {
  HYPERDRIVE: Hyperdrive;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  APP_URL: string;
  MAIL_FROM?: string;
  RESEND_API_KEY?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  GMAIL_ADDRESS?: string;
  GMAIL_APP_PASSWORD?: string;
  /** Locks the service keys that the admin types into Settings. */ SETTINGS_KEY?: string;
}

export interface SessionUser {
  id: number; email: string; name: string; phone: string | null; role: Role; permissions: Module[];
  must_change_password: boolean; email_verified: boolean; address: string | null; city: string | null; state: string | null; pincode: string | null;
}

export function connect(url: string) {
  // Neon adds channel_binding to its addresses, which this library would pass on as an unknown setting.
  return postgres(url.replace(/([?&])channel_binding=[^&]*&?/, "$1"), {
    max: 4,
    fetch_types: false,
    // bigint columns hold paise and ids, both far below 2^53
    types: { bigint: { to: 20, from: [20], serialize: (v: unknown) => String(v), parse: (v: string) => Number(v) },
             numeric: { to: 1700, from: [1700], serialize: (v: unknown) => String(v), parse: (v: string) => Number(v) },
             date: { to: 1082, from: [1082], serialize: (v: unknown) => String(v), parse: (v: string) => v } },
  });
}
export type Sql = ReturnType<typeof connect>;
export type Tx = postgres.TransactionSql<{ bigint: number; numeric: number; date: string }>;

export type AppEnv = { Bindings: Bindings; Variables: { sql: Sql; user: SessionUser | null; sessionHash: string | null } };
export type Ctx = Context<AppEnv>;

/** Who may call a route. Every route must state one: there is no default, so none can be left open by accident. */
export type Access = "public" | "user" | "staff" | "tech" | "admin" | Module;

export const registry: { method: string; path: string; access: Access }[] = [];
export const api = new Hono<AppEnv>();

const MODULE_RULES = new Set<Access>([...MODULES]);

export const can = (u: SessionUser | null, m: Module) => !!u && (u.role === "admin" || (u.role === "employee" && u.permissions.includes(m)));

function check(access: Access, user: SessionUser | null, path: string) {
  if (access === "public") return;
  if (!user) fail(401, "Sign in to continue.");
  if (user.must_change_password && !["/auth/password"].includes(path)) fail(403, "Choose a new password before you continue.");
  if (access === "user") return;
  if (user.role === "customer") fail(403, "You don't have access to this.");
  if (access === "staff") return;
  if (user.role === "admin") return;
  if (access === "tech" && user.role === "technician") return;
  if (MODULE_RULES.has(access) && can(user, access as Module)) return;
  fail(403, "You don't have access to this. Ask your admin to turn it on.");
}

export function route(method: "get" | "post" | "patch" | "delete", path: string, access: Access, handler: (c: Ctx) => Promise<Response>) {
  registry.push({ method, path, access });
  api[method](path, async (c) => {
    check(access, c.get("user"), path);
    return handler(c as Ctx);
  });
}

export function fail(status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 502 | 503, message: string): never {
  throw new HTTPException(status, { message });
}

/** Reads a JSON body and rejects anything the schema doesn't name (strictObject), so extra fields can't reach the database. */
export async function body<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.infer<T>> {
  if (!c.req.header("content-type")?.startsWith("application/json")) fail(415, "Send JSON.");
  const text = await c.req.text();
  if (text.length > 512_000) fail(413, "That request is too large.");
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { fail(400, "The request wasn't valid JSON."); }
  return parse(schema, raw);
}
/** Reads a form that carries one file. Fields the schema doesn't name are refused, and the file comes back as plain bytes: its name and type are ignored. */
export async function upload<T extends z.ZodType>(c: Ctx, schema: T, name: string, max: number, tooBig: string): Promise<{ data: z.infer<T>; bytes: Uint8Array<ArrayBuffer> | null }> {
  if (!c.req.header("content-type")?.startsWith("multipart/form-data")) fail(415, "Send a form.");
  if (Number(c.req.header("content-length") ?? max * 2) > max + 10_000) fail(413, tooBig);
  const form = await c.req.formData().catch(() => fail(400, "The form couldn't be read.")), file = form.get(name), rest: [string, unknown][] = [];
  form.forEach((v, k) => { if (k !== name) rest.push([k, v]); });
  const bytes = file && typeof file !== "string" ? new Uint8Array(await (file as File).arrayBuffer()) : null;
  if (bytes && bytes.length > max) fail(413, tooBig);
  return { data: parse(schema, Object.fromEntries(rest)), bytes };
}
export function query<T extends z.ZodType>(c: Ctx, schema: T): z.infer<T> {
  return parse(schema, c.req.query());
}
function parse<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> {
  // PostgreSQL can't store a null character, so refuse it here instead of failing later.
  if (JSON.stringify(raw)?.includes("\\u0000")) fail(400, "The text contains a character that isn't allowed.");
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const i = r.error.issues[0]!;
  fail(400, i.path.length ? `${i.path.join(" ").replaceAll("_", " ")}: ${i.message}` : i.message);
}
export function idParam(c: Ctx, name = "id") {
  const v = c.req.param(name) ?? "";
  if (!/^\d{1,15}$/.test(v)) fail(404, "Not found.");
  return Number(v);
}

export const f = {
  text: (max: number) => z.string().trim().max(max),
  req: (max: number) => z.string().trim().min(1, "is required").max(max),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter a valid email address")),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number"),
  optPhone: z.string().trim().regex(/^(\+?[0-9 ()-]{7,20})?$/, "Enter a valid phone number"),
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit PIN code"),
  gstin: z.string().trim().toUpperCase().regex(/^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z])?$/, "Enter a valid 15-character GSTIN"),
  paise: z.number().int().min(0).max(100_000_000_00),
  date: z.iso.date(),
  password: z.string().min(10, "Use at least 10 characters").max(200),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  size: z.coerce.number().int().min(1).max(1000).default(25),
  range: { from: z.iso.date().optional(), to: z.iso.date().optional() },
};

export const like = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;

export async function limit(sql: Sql, key: string, max: number, seconds: number) {
  const [r] = await sql`
    insert into rate_limits (key) values (${key})
    on conflict (key) do update set
      hits = case when rate_limits.window_start < now() - make_interval(secs => ${seconds}) then 1 else rate_limits.hits + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${seconds}) then now() else rate_limits.window_start end
    returning hits`;
  if (r!.hits > max) fail(429, "Too many attempts. Wait a few minutes and try again.");
}
export const ip = (c: Ctx) => c.req.header("cf-connecting-ip") ?? "local";

export async function nextNumber(tx: Tx, name: "enquiry" | "quotation" | "invoice" | "ticket") {
  const [r] = await tx`update counters set value = value + 1 where name = ${name} returning value`;
  return `${{ enquiry: "RFE", quotation: "RFQ", invoice: "RFI", ticket: "RFS" }[name]}-${r!.value}`;
}

export function audit(c: Ctx, sql: Sql | Tx, action: string, entity: string, id: string | number, detail: Record<string, string | number | boolean | null | undefined> = {}) {
  return (sql as Sql)`insert into audit_log (user_id, action, entity, entity_id, detail) values (${c.get("user")?.id ?? null}, ${action}, ${entity}, ${String(id)}, ${(sql as Sql).json(JSON.parse(JSON.stringify(detail)))})`;
}

// Runs the built site on your own computer at http://localhost:8787, the way Vercel does.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { listener } from "../src/server/listener.ts";
import type { Bindings } from "../src/worker/core.ts";
import { forever, pages, step } from "./headers.ts";

const vars = existsSync(".dev.vars") ? Object.fromEntries([...readFileSync(".dev.vars", "utf8").matchAll(/^([A-Z_]+)="?([^"\n]*)"?/gm)].map((m) => [m[1], m[2]])) : {};
const env = { APP_URL: "http://localhost:8787", ...vars, ...process.env } as unknown as Bindings;
if (!env.DATABASE_URL) { console.error("Set DATABASE_URL in .dev.vars first (see README)."); process.exit(1); }
const api = listener(env, false, (p) => void p.catch(console.error));
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".wasm": "application/wasm", ".woff2": "font/woff2", ".txt": "text/plain" };

createServer((req, res) => {
  const path = (req.url ?? "/").split("?")[0]!;
  if (/^\/(api|media)\//.test(path)) { delete req.headers["x-real-ip"]; return void api(req, res); }
  let file = "";
  try { file = join("dist", normalize(decodeURIComponent(path))); if (!file.startsWith("dist") || !statSync(file).isFile()) file = ""; } catch { file = ""; }
  const headers = { ...(path.startsWith("/step/") ? step : pages), ...(file && /^\/(assets|step)\//.test(path) ? forever : {}) };
  file ||= "dist/index.html";
  res.writeHead(200, { ...headers, "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" }).end(req.method === "HEAD" ? undefined : readFileSync(file));
}).listen(8787, () => console.log("Open http://localhost:8787"));

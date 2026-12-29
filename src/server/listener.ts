import { getRequestListener } from "@hono/node-server";
import type { Bindings } from "../worker/core.ts";
import app from "../worker/index.ts";

/** Runs the API as an ordinary Node request handler, on Vercel and on your own computer. */
export function listener(env: Bindings, https: boolean, waitUntil: (p: Promise<unknown>) => void) {
  return getRequestListener((req) => {
    // Vercel ends HTTPS before the request gets here, so put it back: cookies and the same-site check depend on it.
    const url = https ? req.url.replace(/^http:/, "https:") : req.url;
    const r = url === req.url ? req : new Request(url, { method: req.method, headers: req.headers, body: req.body, duplex: "half" } as RequestInit);
    return app.fetch(r, env, { waitUntil, passThroughOnException() {}, props: {} } as never);
  }, { overrideGlobalObjects: false });
}

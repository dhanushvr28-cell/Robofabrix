// Packs dist (the pages) and the API into .vercel/output, the folder Vercel publishes. Vercel runs this through "npm run vercel-build".
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { forever, pages, step } from "./headers.ts";

const out = ".vercel/output", fn = `${out}/functions/api.func`;
rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });
cpSync("dist", `${out}/static`, { recursive: true });
await build({
  entryPoints: ["src/server/vercel.ts"], outfile: `${fn}/index.mjs`, bundle: true, platform: "node", target: "node22", format: "esm",
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const json = (path: string, data: unknown) => writeFileSync(path, JSON.stringify(data, null, 2));
json(`${fn}/package.json`, { type: "module" });
// Keep this region next to the database's.
json(`${fn}/.vc-config.json`, { runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 30, regions: ["sin1"] });
json(`${out}/config.json`, {
  version: 3,
  routes: [
    { src: "/(?:api|media)/.*", dest: "/api" },
    { src: "/step/.*", headers: step, continue: true },
    { src: "/(?!step/).*", headers: pages, continue: true },
    { handle: "filesystem" },
    { src: "/.*", dest: "/index.html" },
    { handle: "hit" },
    { src: "/(?:assets|step)/.*", headers: forever, continue: true },
  ],
});
console.log("Packed for Vercel.");

// Lays out dist and the server the way Vercel expects (Build Output API, version 3). Run through "npm run build:vercel".
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

// On Vercel itself, bring the live database up to date before the new version goes out. Updates only ever add to it.
if (process.env.VERCEL_ENV === "production" && (process.env.DATABASE_URL || process.env.POSTGRES_URL)) {
  const run = (file: string) => execFileSync(process.execPath, [file], { stdio: "inherit" });
  run("scripts/migrate.ts");
  if (process.env.SETUP_CATALOGUE || process.env.SETUP_ADMIN_EMAIL) run("scripts/first-setup.ts");
}

const out = ".vercel/output", fn = `${out}/functions/api/server.func`;
rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });
cpSync("dist", `${out}/static`, { recursive: true, filter: (f) => !f.endsWith("_headers") });

await build({
  entryPoints: ["src/vercel/server.ts"], outfile: `${fn}/index.mjs`, bundle: true, platform: "node", target: "node22", format: "esm",
  // some packages still call require() for Node's own modules
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }, logLevel: "warning",
});
writeFileSync(`${fn}/package.json`, '{"type":"module"}');
// Keep this region next to the database's: every page asks the database several things, so that distance matters most.
writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 30, regions: ["iad1"] }));

// The server sets its own headers, so the general rule leaves /api and /media alone.
// The safety headers live in one place, public/_headers, and are used on both hosts.
const rules: { src: string; headers: Record<string, string>; continue: true }[] = [];
for (const line of readFileSync("public/_headers", "utf8").split("\n")) {
  if (/^\S/.test(line)) rules.push({ src: line.trim() === "/*" ? "^/(?!api/|media/).*$" : `^${line.trim().replace("*", ".*")}$`, headers: {}, continue: true });
  else if (line.trim() && !line.trim().startsWith("!")) { const at = line.indexOf(":"); rules.at(-1)!.headers[line.slice(0, at).trim()] = line.slice(at + 1).trim(); }
}
writeFileSync(`${out}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    ...rules,
    { src: "^(/(?:api|media)/.*)$", dest: "/api/server?rf_path=$1" },
    { src: "^/sitemap\\.xml$", dest: "/api/server?rf_path=/api/sitemap.xml" },
    { handle: "filesystem" },
    { src: "^/(?!assets/|step/).*$", dest: "/index.html" }, // every page address opens the app
  ],
  crons: [{ path: "/api/cron", schedule: "30 20 * * *" }],
}, null, 2));
console.log(`Ready for Vercel in ${out}`);

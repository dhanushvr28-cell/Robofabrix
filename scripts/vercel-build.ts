// Vercel runs this for each deployment. Only a live deployment touches the database, so previews can't change it.
import { execSync } from "node:child_process";
const run = (c: string) => execSync(c, { stdio: "inherit" });
if (process.env.VERCEL_ENV === "production") {
  if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
    run("node scripts/migrate.ts");
    if (process.env.SAMPLE_CATALOGUE === "1") run("node scripts/seed.ts");
    run("node scripts/setup-live.ts");
  } else console.warn("No DATABASE_URL yet. The pages will open, but products and sign-in need a database (README, step 2).");
}
run("npm run build");
run("node scripts/build-vercel.ts");

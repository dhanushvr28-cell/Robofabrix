import { readdirSync, readFileSync } from "node:fs";
import { sql } from "./_db.ts";

await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz default now())`;
for (const file of readdirSync("db").filter((f) => f.endsWith(".sql")).sort()) {
  const [done] = await sql`select 1 from schema_migrations where name = ${file}`;
  if (done) continue;
  await sql.begin(async (tx) => {
    await tx.unsafe(readFileSync(`db/${file}`, "utf8"));
    await tx`insert into schema_migrations (name) values (${file})`;
  });
  console.log("Applied", file);
}
console.log("Database is up to date.");
await sql.end();

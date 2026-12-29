// Creates the admin account, or resets its password if it already exists.
// Usage: npm run create-admin -- you@example.com "Your name"
import { sql } from "./_db.ts";
import { hashPassword, randomPassword } from "../src/worker/crypto.ts";

const email = (process.argv[2] ?? "robofabrix@gmail.com").toLowerCase();
const name = process.argv[3] ?? "Robofabrix Admin";
const password = randomPassword();
const hash = await hashPassword(password);
const [existing] = await sql`select id, role from users where lower(email) = ${email}`;
if (existing && existing.role !== "admin") {
  console.error("That email already belongs to a customer or employee. Use a different one.");
  process.exit(1);
}
if (existing) {
  await sql`update users set password_hash = ${hash}, must_change_password = true, active = true where id = ${existing.id}`;
  await sql`delete from sessions where user_id = ${existing.id}`;
} else {
  await sql`insert into users (email, name, role, password_hash, must_change_password) values (${email}, ${name}, 'admin', ${hash}, true)`;
}
console.log(`\nAdmin email:        ${email}\nTemporary password: ${password}\n\nYou will choose your own password the first time you sign in.`);
await sql.end();

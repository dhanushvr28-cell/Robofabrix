// Runs during a live Vercel build, after the tables are up to date. Makes the first admin account if there is none.
// The temporary password is printed in the build log, which only your Vercel account can open. It must be changed at first sign-in.
import { sql } from "./_db.ts";
import { hashPassword, randomPassword } from "../src/worker/crypto.ts";

const [admin] = await sql`select 1 from users where role = 'admin' limit 1`;
if (!admin) {
  const email = (process.env.ADMIN_EMAIL || "robofabrix@gmail.com").toLowerCase(), password = randomPassword();
  await sql`insert into users (email, name, role, password_hash, must_change_password) values (${email}, 'Robofabrix Admin', 'admin', ${await hashPassword(password)}, true)`;
  console.log(`\nAdmin email:        ${email}\nTemporary password: ${password}\n\nSign in at /staff now and choose your own password.\n`);
}
await sql.end();

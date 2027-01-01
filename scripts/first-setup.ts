// One-time setup of a live site, run inside the host's build when these are given to that build only:
//   SETUP_CATALOGUE=1                          adds the sample parts, if the shop has never had a product
//   SETUP_ADMIN_EMAIL and SETUP_ADMIN_TOKEN_HASH  makes the admin, and a link that lets them choose their own password once, within 48 hours
// The link's token never appears here or in the build log: only its SHA-256 hash is passed in.
import { sql } from "./_db.ts";
import { hashPassword, randomPassword } from "../src/worker/crypto.ts";

const email = process.env.SETUP_ADMIN_EMAIL?.trim().toLowerCase(), hash = process.env.SETUP_ADMIN_TOKEN_HASH;
console.log("Database region:", /\.([a-z]+-[a-z]+-\d)\./.exec(process.env.DATABASE_URL ?? "")?.[1] ?? "unknown");
if (email && /^[0-9a-f]{64}$/.test(hash ?? "")) {
  let [u] = await sql`select id, role from users where lower(email) = ${email}`;
  if (u && u.role !== "admin") console.log("That email already belongs to a customer or a team member, so no admin was made.");
  else {
    if (u) console.log("The admin account already exists. Its password still works until the link is used.");
    else { [u] = await sql`insert into users (email, name, role, password_hash) values (${email}, 'Robofabrix Admin', 'admin', ${await hashPassword(randomPassword())}) returning id, role`; console.log("Admin account made."); }
    const [was] = await sql`select (select count(*)::int from password_resets where user_id = ${u!.id}) as unused_links, (select count(*)::int from sessions where user_id = ${u!.id}) as sign_ins, (select active from users where id = ${u!.id}) as active`;
    console.log("Admin login before this link:", JSON.stringify(was));
    await sql`delete from password_resets where user_id = ${u!.id}`;
    await sql`insert into password_resets values (${hash!}, ${u!.id}, now() + interval '48 hours')`;
    const [ok] = await sql`select 1 from password_resets where token_hash = ${hash!} and expires_at > now() + interval '47 hours'`;
    console.log(ok ? "New link saved. It works once, for 48 hours." : "The link was not saved.");
  }
}
const [n] = await sql`select (select count(*)::int from users where role = 'admin') as admins, (select count(*)::int from users where role = 'customer') as customers, (select count(*)::int from bills) as bills, (select count(*)::int from products) as products`;
console.log("Before the catalogue:", JSON.stringify(n));
// The sample catalogue shares this connection and closes it when it has finished.
if (process.env.SETUP_CATALOGUE === "1") await import("./seed.ts"); else await sql.end();

// npm run seed            adds the sample catalogue
// npm run seed -- --demo  also adds made-up customers, bills, enquiries, tasks and test logins (never on the live site)
import { writeFileSync } from "node:fs";
import { sql } from "./_db.ts";
import { createBill, linesFor, returnStock } from "../src/worker/billing.ts";
import { nextNumber } from "../src/worker/core.ts";
import { hashPassword, randomPassword } from "../src/worker/crypto.ts";

const [any] = await sql`select 1 from products limit 1`;
if (any) { console.log("Products already exist, so nothing was added."); await sql.end(); process.exit(); }

type P = [sku: string, model: string, name: string, price: number, cost: number, stock: number, low: number, hsn: string, desc: string, specs: [string, string][]];
const catalogue: [name: string, slug: string, art: string, items: P[]][] = [
  ["Motors", "motors", "gearmotor", [
    ["MTR-201", "bo-motor", "BO gear motor, dual shaft, 150 rpm", 69, 34, 412, 60, "85011019", "The yellow motor found in most two-wheel and four-wheel robot kits. The shaft comes out on both sides.", [["Speed at 6 V", "150 rpm"], ["Voltage", "3 to 9 V"], ["Shaft", "Dual, 5.5 mm, with flats"], ["Length", "70 mm"]]],
  ]],
  ["Chassis and wheels", "chassis-and-wheels", "wheel", [
    ["CHS-701", "chassis-4wd", "Four-wheel acrylic chassis kit", 649, 395, 96, 8, "84799090", "Two decks, four BO motors, four wheels and all the screws.", [["Deck size", "255 mm long"], ["Motors", "4 included"], ["Material", "3 mm acrylic"]]],
    ["CHS-702", "wheel-65", "Rubber wheel, 65 mm", 45, 19, 520, 80, "87089900", "Pushes straight onto the BO gear motor shaft.", [["Diameter", "65 mm"], ["Width", "27 mm"]]],
    ["CHS-703", "mecanum", "Mecanum wheel set, 80 mm, 4 pieces", 1799, 1180, 6, 8, "87089900", "Lets a robot move sideways. Two left and two right wheels.", [["Diameter", "80 mm"], ["Load", "15 kg per set"], ["Rollers", "10 per wheel"]]],
    ["CHS-704", "ball-caster", "Ball caster wheel, metal", 59, 24, 0, 25, "87089900", "The third wheel for two-motor robots.", [["Height", "16 mm"], ["Ball", "Steel, 12 mm"]]],
  ]],
];

const ids: Record<string, number> = {};
await sql.begin(async (tx) => {
  for (const [name, slug, art, items] of catalogue) {
    const [c] = await tx`insert into categories (name, slug, art) values (${name}, ${slug}, ${art}) returning id`;
    for (const [sku, model, title, price, cost, stock, low, hsn, desc, specs] of items) {
      const [p] = await tx`insert into products (sku, slug, name, category_id, hsn, description, specs, price_paise, cost_paise, stock, low_stock_at, model)
        values (${sku}, ${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}, ${title}, ${c!.id}, ${hsn}, ${desc}, ${tx.json(specs)}, ${price * 100}, ${cost * 100}, ${stock}, ${low}, ${model}) returning id`;
      ids[sku] = p!.id;
      if (stock) await tx`insert into stock_movements (product_id, kind, qty, unit_cost_paise, note, moved_on) values (${p!.id}, 'opening', ${stock}, ${cost * 100}, 'Opening stock', current_date - 150)`;
    }
  }
});
console.log("Added the sample catalogue.");

if (process.argv.includes("--demo")) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
  const logins: string[] = [];
  const person = async (name: string, email: string, role: string, permissions: string[]) => {
    const pw = randomPassword();
    logins.push(`${role}\t${email}\t${pw}`);
    const [u] = await sql`insert into users (name, email, role, permissions, password_hash) values (${name}, ${email}, ${role}, ${sql.json(permissions)}, ${await hashPassword(pw)}) returning id`;
    return u!.id as number;
  };
  const admin = await person("Demo Admin", "admin@example.com", "admin", []);
  const e1 = await person("Nila Varman", "nila@example.com", "employee", ["enquiries", "bills", "inventory", "tasks"]);
  const e2 = await person("Arjun Das", "arjun@example.com", "employee", ["tasks", "enquiries"]);
  const tech = await person("Ravi Kumar", "ravi@example.com", "technician", []);
  const shopper = await person("Meera Iyer", "meera@example.com", "customer", []);
  const people = [["Kavin Prakash", "Coimbatore"], ["Divya Raman", "Salem"], ["Rahul Menon", "Kochi"], ["Sample Engineering College", "Erode"], ["Asha Kulkarni", "Pune"], ["Example Automation Works", "Chennai"], ["Farhan Ali", "Madurai"], ["Test Public School", "Tiruppur"], ["Lakshmi Suresh", "Trichy"], ["Vikram Shetty", "Bengaluru"]] as const;
  const stocked = ["MTR-201", "CHS-701", "CHS-702"].map((k) => ids[k]!);
  for (let d = 120; d >= 0; d -= 1) {
    for (let k = 0; k < (d % 3 === 0 ? 2 : 1); k++) {
      if (rnd() < 0.25 && d > 1) continue;
      const [name, city] = pick([...people]), b2b = /College|Works|School/.test(name), phone = `90000000${String(10 + people.findIndex((p) => p[0] === name))}`;
      const chosen = [...new Set([pick(stocked), pick(stocked), pick(stocked)])];
      const [low] = await sql`select count(*)::int as n from products where id in ${sql(chosen)} and stock < 12`;
      if (low!.n) continue;
      await sql.begin(async (tx) => {
        const academic = b2b && rnd() < 0.4, quote = rnd() < 0.12, online = !b2b && rnd() < 0.5;
        const lines = await linesFor(tx, chosen.map((product_id) => ({ product_id, qty: product_id === ids["CHS-701"] ? 1 : (academic ? 6 : 1) + Math.floor(rnd() * 3) })), false);
        const b = await createBill(tx, quote ? "quotation" : "invoice", { origin: online ? "online" : "counter", user_id: name === "Divya Raman" ? shopper : null, enquiry_id: null, channel: academic ? "academic" : "ecommerce", customer_type: b2b ? "b2b" : "b2c", customer_name: name, phone, email: "", gstin: "", address: "12 Sample Street", city, state: "Tamil Nadu", pincode: "641001", payment_mode: quote ? "" : pick(["upi", "cash", "card", "bank_transfer"]), payment_status: quote || d < 2 ? "unpaid" : "paid", remarks: "", created_by: online ? null : pick([admin, e1]) }, lines, quote ? "quotation" : d < 2 && online ? "placed" : d < 5 ? "packed" : "delivered");
        const date = sql`(now() at time zone 'Asia/Kolkata')::date - ${d}::int`;
        await tx`update bills set bill_date = ${date} where id = ${b.id}`;
        await tx`update stock_movements set moved_on = ${date} where bill_id = ${b.id}`;
        if (!quote && d > 10 && rnd() < 0.04) { await tx`update bills set status = 'refunded', payment_status = 'refunded' where id = ${b.id}`; await returnStock(tx, b.id, b.number, admin); }
      });
    }
  }
  const asks: [string, string, string, string, string, string, number, string][] = [
    ["Sample Engineering College", "Erode", "academic", "phone", "b2b", "quotation", 32450, "50 chassis kits for the robotics lab in February."],
    ["Example Automation Works", "Chennai", "ecommerce", "email", "b2b", "approved", 13800, "200 BO motors. Needs a GST invoice."],
    ["Asha Kulkarni", "Pune", "ecommerce", "website", "b2c", "new", 0, "Will the 65 mm wheel fit a single-shaft BO motor?"],
    ["Test Public School", "Tiruppur", "academic", "whatsapp", "b2b", "contacted", 12980, "20 four-wheel kits for the science club."],
    ["Vikram Shetty", "Bengaluru", "ecommerce", "walk_in", "b2c", "in_progress", 7200, "Four sets of mecanum wheels for a sideways robot."],
    ["Farhan Ali", "Madurai", "ecommerce", "whatsapp", "b2c", "testing", 1420, "Two assembled chassis for a competition."],
    ["Rahul Menon", "Kochi", "ecommerce", "website", "b2c", "new", 0, "Do you ship to Kerala by post?"],
    ["Lakshmi Suresh", "Trichy", "ecommerce", "phone", "b2c", "dropped", 1770, "30 ball casters."],
    ["Kavin Prakash", "Coimbatore", "ecommerce", "walk_in", "b2c", "completed", 1298, "Two chassis kits."],
  ];
  for (const [i, [n, city, ch, src, t, st, v, m]] of asks.entries())
    await sql.begin(async (tx) => { await tx`insert into enquiries (code, customer_name, phone, city, channel, source, customer_type, status, value_paise, message, assigned_to, drop_reason, enquiry_date) values (${await nextNumber(tx, "enquiry")}, ${n}, ${`90000000${10 + i}`}, ${city}, ${ch}, ${src}, ${t}, ${st}, ${v * 100}, ${m}, ${i % 3 ? pick([e1, e2]) : null}, ${st === "dropped" ? "Needed them sooner than we could restock" : ""}, current_date - ${(asks.length - i) * 2}::int)`; });
  const jobs: [string, number, string, string, number | null, [string, boolean][]][] = [
    ["Count the wheel shelf against the system", e1, "high", "Inventory", -2, [["65 mm wheels", true], ["Mecanum sets", true], ["Ball casters", false]]],
    ["Write the chassis kit assembly guide", e2, "medium", "E-commerce", 9, [["Parts list", true], ["Photos", false], ["Steps", false], ["Test build", false]]],
    ["Assemble a demo robot for the college visit", e2, "high", "Project", 4, []],
    ["Photograph the new BO motor stock", e1, "low", "E-commerce", 12, []],
  ];
  for (const [t, a, p, c, d, s] of jobs) await sql`insert into tasks (title, assignee_id, created_by, priority, category, deadline, subtasks, status) values (${t}, ${a}, ${admin}, ${p}, ${c}, current_date + ${d}::int, ${sql.json(s.map(([title, done]) => ({ title, done })))}, ${s.length ? "in_progress" : "assigned"})`;
  await sql`insert into checks (product_id, kind, was, found, proposed, source, note, status, created_by) values (${ids["CHS-702"]!}, 'price', 4500, 5200, 4900, 'Ritchie Street shop', 'Two shops sell it above 50', 'pending', ${tech}), (${ids["CHS-704"]!}, 'restock', 0, 200, 200, '', 'Out for a week', 'pending', ${tech})`;
  const [done] = await sql`select id, number from bills where user_id = ${shopper} and status = 'delivered' order by id desc limit 1`;
  for (const [kind, subject, text, bill] of [["repair", "BO motor stopped turning", "One motor from my order hums but doesn't turn. Can you repair it?", done?.id ?? null], ["product", "Will the 65 mm wheel fit a metal gear motor?", "The shaft is 6 mm round.", null]] as const)
    await sql.begin(async (tx) => { const [t] = await tx`insert into tickets (code, user_id, bill_id, kind, subject, repair_status) values (${await nextNumber(tx, "ticket")}, ${shopper}, ${bill}, ${kind}, ${subject}, ${kind === "repair" ? "requested" : ""}) returning id`; await tx`insert into ticket_messages (ticket_id, user_id, body) values (${t!.id}, ${shopper}, ${text})`; });
  await sql`insert into stock_movements (product_id, kind, qty, unit_cost_paise, note, moved_on) values (${ids["MTR-201"]!}, 'wastage', -4, 3400, 'Stripped gears in test', current_date - 6)`;
  await sql`update products set stock = stock - 4 where id = ${ids["MTR-201"]!}`;
  writeFileSync(".demo-logins.txt", logins.join("\n") + "\n");
  console.log("Added demo records. Test logins are in .demo-logins.txt.");
}
await sql.end();

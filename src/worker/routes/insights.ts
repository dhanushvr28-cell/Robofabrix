import { z } from "zod";
import { can, f, like, query, route, type Ctx } from "../core.ts";
import { filled } from "../vault.ts";

const VALID = (c: Ctx) => {
  const sql = c.get("sql");
  const q = query(c, z.strictObject(f.range));
  return { q, valid: sql`b.kind = 'invoice' and b.status not in ('cancelled','refunded') ${q.from ? sql`and b.bill_date >= ${q.from}::date` : sql``} ${q.to ? sql`and b.bill_date <= ${q.to}::date` : sql``}` };
};

route("get", "/admin/dashboard", "staff", async (c) => {
  const sql = c.get("sql"), me = c.get("user"), { valid } = VALID(c);
  // Sales figures are only for people who can already see bills or reports.
  if (!can(me, "bills") && !can(me, "reports")) return c.json({ sales: null, components: [], days: [] });
  const [s] = await sql`select coalesce(sum(b.total_paise),0)::bigint as sales_paise, count(*)::int as bills from bills b where ${valid}`;
  const components = await sql`select i.name, i.sku, sum(i.qty)::int as qty, sum(i.total_paise)::bigint as total_paise from bill_items i join bills b on b.id = i.bill_id where ${valid} and i.product_id is not null group by i.name, i.sku order by qty desc, i.name`;
  const days = await sql`select b.bill_date as day, sum(b.total_paise)::bigint as total_paise from bills b where ${valid} group by 1 order by 1`;
  return c.json({ sales: s, components, days });
});

route("get", "/admin/pnl", "pnl", async (c) => {
  const sql = c.get("sql"), { q, valid } = VALID(c);
  const [t] = await sql`select coalesce(sum(i.total_paise),0)::bigint as sales, coalesce(sum(i.tax_paise),0)::bigint as gst,
      coalesce(sum(i.total_paise - i.tax_paise) filter (where b.channel = 'ecommerce'),0)::bigint as ecommerce, coalesce(sum(i.total_paise - i.tax_paise) filter (where b.channel = 'academic'),0)::bigint as academic,
      coalesce(sum(i.unit_cost_paise * i.qty),0)::bigint as cogs, count(*) filter (where i.product_id is not null and i.unit_cost_paise is null)::int as no_cost
    from bill_items i join bills b on b.id = i.bill_id where ${valid}`;
  const [w] = await sql`select coalesce(sum(-qty * coalesce(unit_cost_paise,0)),0)::bigint as wastage from stock_movements where kind = 'wastage' ${q.from ? sql`and moved_on >= ${q.from}::date` : sql``} ${q.to ? sql`and moved_on <= ${q.to}::date` : sql``}`;
  const [stock] = await sql`select coalesce(sum(stock * coalesce(cost_paise,0)),0)::bigint as v from products where not archived`;
  const cols = sql`sum(i.qty)::int as units, sum(i.total_paise - i.tax_paise)::bigint as sales, coalesce(sum(i.total_paise - i.tax_paise) filter (where b.channel = 'ecommerce'),0)::bigint as ecommerce,
    coalesce(sum(i.total_paise - i.tax_paise) filter (where b.channel = 'academic'),0)::bigint as academic, coalesce(sum(i.unit_cost_paise * i.qty),0)::bigint as cogs, count(*) filter (where i.product_id is not null and i.unit_cost_paise is null)::int as no_cost`;
  const categories = await sql`select i.category as name, ${cols} from bill_items i join bills b on b.id = i.bill_id where ${valid} group by 1 order by sales desc`;
  const products = await sql`select i.name, i.sku, ${cols} from bill_items i join bills b on b.id = i.bill_id where ${valid} group by 1, 2 order by sales desc limit 1000`;
  const unsold = await sql`select p.name, p.sku, c.name as category, p.stock, (p.stock * coalesce(p.cost_paise,0))::bigint as value_paise from products p join categories c on c.id = p.category_id
    where not p.archived and p.stock > 0 and not exists (select 1 from bill_items i join bills b on b.id = i.bill_id where i.product_id = p.id and ${valid}) order by value_paise desc limit 1000`;
  return c.json({ totals: { ...t, wastage: w!.wastage, net: t!.sales - t!.gst - t!.cogs - w!.wastage, stock_value: stock!.v }, categories, products, unsold });
});

route("get", "/admin/reports", "reports", async (c) => {
  const sql = c.get("sql"), { valid } = VALID(c);
  // One client = one phone number, or one email when there is no phone.
  const clients = await sql`
    with v as (select b.id, b.customer_name, b.phone, b.email, b.city, b.total_paise, b.payment_mode, b.created_at, b.bill_date,
        coalesce(nullif(right(regexp_replace(b.phone, '\\D', '', 'g'), 10), ''), nullif(lower(b.email), ''), lower(b.customer_name)) as k from bills b where ${valid})
    select (array_agg(customer_name order by id desc))[1] as name, max(phone) as phone, max(email) as email, max(city) as city, count(*)::int as orders, sum(total_paise)::bigint as spent_paise,
      (array_agg(payment_mode order by id desc))[1] as payment_mode, max(bill_date) as last_order,
      (select json_agg(t) from (select i.name, sum(i.qty)::int as qty from bill_items i where i.bill_id = any(array_agg(v.id)) and i.product_id is not null group by i.name order by 2 desc, 1 limit 4) t) as items
    from v group by k order by spent_paise desc limit 2000`;
  const [split] = await sql`select coalesce(sum(b.total_paise) filter (where b.customer_type='b2b'),0)::bigint as b2b, coalesce(sum(b.total_paise) filter (where b.customer_type='b2c'),0)::bigint as b2c,
      coalesce(sum(b.total_paise) filter (where b.origin='online'),0)::bigint as online, coalesce(sum(b.total_paise) filter (where b.origin='counter'),0)::bigint as counter from bills b where ${valid}`;
  return c.json({ clients, split });
});

route("get", "/admin/search", "staff", async (c) => {
  const sql = c.get("sql"), me = c.get("user"), q = query(c, z.strictObject({ q: z.string().trim().min(2).max(80) })), s = like(q.q);
  const none = Promise.resolve([] as unknown[]);
  const [products, bills, enquiries, tasks] = await Promise.all([
    can(me, "inventory") ? sql`select id, name as title, sku as sub from products where not archived and (name ilike ${s} or sku ilike ${s}) order by name limit 5` : none,
    can(me, "bills") ? sql`select id, customer_name as title, number as sub from bills where customer_name ilike ${s} or number ilike ${s} or phone ilike ${s} order by id desc limit 5` : none,
    can(me, "enquiries") ? sql`select id, customer_name as title, code as sub, status from enquiries where customer_name ilike ${s} or code ilike ${s} or phone ilike ${s} order by id desc limit 5` : none,
    can(me, "tasks") ? sql`select id, title, category as sub from tasks where title ilike ${s} ${me!.role === "admin" ? sql`` : sql`and assignee_id = ${me!.id}`} order by id desc limit 5` : none,
  ]);
  return c.json({ products, bills, enquiries, tasks });
});

route("get", "/admin/notifications", "staff", async (c) => {
  const sql = c.get("sql"), me = c.get("user"), out: { text: string; to: string; tone: string }[] = [];
  const n = async (q: Promise<unknown>) => ((await q) as [{ n: number }])[0].n;
  const plural = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  if (can(me, "bills")) {
    const k = await n(sql`select count(*)::int as n from bills where status = 'placed'`);
    const m = await n(sql`select count(*)::int as n from bills where kind = 'invoice' and payment_status = 'unpaid' and payment_ref <> '' and status not in ('cancelled','refunded')`);
    if (m) out.push({ text: `${plural(m, "payment is", "payments are")} waiting for you to check`, to: "/admin/bills?payment=check", tone: "gold" });
    const late = await n(sql`select count(*)::int as n from bills where status = 'cancelled' and payment_status = 'paid'`);
    if (late) out.push({ text: `${plural(late, "cancelled order was", "cancelled orders were")} paid and ${late === 1 ? "needs" : "need"} a refund`, to: "/admin/bills?status=cancelled&payment=paid", tone: "bad" });
    if (k) out.push({ text: `${plural(k, "website order is", "website orders are")} waiting to be confirmed`, to: "/admin/bills?status=placed", tone: "gold" });
  }
  if (can(me, "enquiries")) {
    const k = await n(sql`select count(*)::int as n from enquiries where status = 'new'`);
    if (k) out.push({ text: `${plural(k, "new enquiry needs", "new enquiries need")} a reply`, to: "/admin/enquiries?status=new", tone: "gold" });
  }
  if (can(me, "support")) {
    const k = await n(sql`select count(*)::int as n from tickets where status in ('open','with_admin')`);
    if (k) out.push({ text: `${plural(k, "support ticket needs", "support tickets need")} a reply`, to: "/admin/support", tone: "gold" });
  }
  if (me!.role === "admin") {
    const k = await n(sql`select count(*)::int as n from checks where status = 'pending'`);
    if (k) out.push({ text: `${plural(k, "request from a technician needs", "requests from technicians need")} your approval`, to: "/admin/approvals", tone: "gold" });
    if (!(await filled(c)).mail) out.push({ text: "Connect your Gmail so people get codes and can reset a forgotten password", to: "/admin/settings?tab=email", tone: "bad" });
    const [s] = await sql`select upi_on and upi_id = '' as upi, bank_on and bank_account = '' as bank from settings`;
    if (s!.upi || s!.bank) out.push({ text: `Add your ${[s!.upi && "UPI ID", s!.bank && "bank account"].filter(Boolean).join(" and ")} so customers can pay`, to: "/admin/settings?tab=payments", tone: "bad" });
  }
  if (can(me, "inventory")) {
    const o = await n(sql`select count(*)::int as n from products where not archived and not quote_only and stock = 0`);
    if (o) out.push({ text: `${plural(o, "product is", "products are")} out of stock`, to: "/admin/inventory?show=out", tone: "bad" });
    const l = await n(sql`select count(*)::int as n from products where not archived and not quote_only and stock > 0 and stock <= low_stock_at`);
    if (l) out.push({ text: `${plural(l, "product is", "products are")} running low`, to: "/admin/inventory?show=low", tone: "warn" });
  }
  if (can(me, "tasks")) {
    const k = await n(sql`select count(*)::int as n from tasks where status <> 'completed' and deadline < (now() at time zone 'Asia/Kolkata')::date ${me!.role === "admin" ? sql`` : sql`and assignee_id = ${me!.id}`}`);
    if (k) out.push({ text: `${plural(k, "task is", "tasks are")} past the deadline`, to: "/admin/tasks?status=delayed", tone: "bad" });
  }
  return c.json(out);
});

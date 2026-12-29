import { fail, nextNumber, type Tx } from "./core.ts";

export interface Line { product_id: number | null; name: string; sku: string; hsn: string; category: string; qty: number; unit_price_paise: number; gst_rate: number; unit_cost_paise: number | null; quote_only: boolean }

const totals = (l: Line) => {
  const total = l.unit_price_paise * l.qty;
  return { total, tax: Math.round(total - total / (1 + l.gst_rate / 100)) }; // prices include GST
};

/** Looks up products by id and locks them, so two orders can't sell the same last unit. Rows are locked in id order to avoid deadlocks. */
export async function linesFor(tx: Tx, wanted: { product_id: number; qty: number }[], shopper: boolean): Promise<Line[]> {
  const ids = [...new Set(wanted.map((w) => w.product_id))];
  if (!ids.length) return [];
  if (ids.length !== wanted.length) fail(400, "The same product is listed twice. Combine the quantities.");
  const rows = await tx`
    select p.id, p.name, p.sku, p.hsn, p.price_paise, p.gst_rate, p.cost_paise, p.quote_only, c.name as category
    from products p join categories c on c.id = p.category_id
    where p.id in ${tx(ids)} and not p.archived ${shopper ? tx`and p.published and not p.quote_only` : tx``} order by p.id for update of p`;
  return wanted.map((w) => {
    const p = rows.find((r) => r.id === w.product_id);
    if (!p) fail(409, "A product in this list is no longer available.");
    return { product_id: p.id, name: p.name, sku: p.sku, hsn: p.hsn, category: p.category, qty: w.qty, unit_price_paise: p.price_paise, gst_rate: p.gst_rate, unit_cost_paise: p.cost_paise, quote_only: p.quote_only };
  });
}

export const delivery = (paise: number): Line => ({ product_id: null, name: "Delivery", sku: "", hsn: "9968", category: "Delivery", qty: 1, unit_price_paise: paise, gst_rate: 18, unit_cost_paise: null, quote_only: false });

export async function takeStock(tx: Tx, billId: number, number: string, userId: number | null) {
  const items = await tx`select i.id, i.product_id, i.qty, i.name, i.unit_cost_paise from bill_items i join products p on p.id = i.product_id where i.bill_id = ${billId} and not i.stock_taken and not p.quote_only order by p.id`;
  for (const i of items) {
    const [p] = await tx`update products set stock = stock - ${i.qty} where id = ${i.product_id} and stock >= ${i.qty} returning cost_paise`;
    if (!p) fail(409, `There isn't enough stock of ${i.name}.`);
    await tx`update bill_items set stock_taken = true, unit_cost_paise = ${p.cost_paise} where id = ${i.id}`;
    await tx`insert into stock_movements (product_id, kind, qty, unit_cost_paise, bill_id, note, created_by) values (${i.product_id}, 'sale', ${-i.qty}, ${p.cost_paise}, ${billId}, ${number}, ${userId})`;
  }
}

export async function returnStock(tx: Tx, billId: number, number: string, userId: number | null) {
  const items = await tx`update bill_items set stock_taken = false where bill_id = ${billId} and stock_taken returning product_id, qty, unit_cost_paise`;
  for (const i of items) {
    if (!i.product_id) continue;
    await tx`update products set stock = stock + ${i.qty} where id = ${i.product_id}`;
    await tx`insert into stock_movements (product_id, kind, qty, unit_cost_paise, bill_id, note, created_by) values (${i.product_id}, 'return', ${i.qty}, ${i.unit_cost_paise}, ${billId}, ${`Cancelled ${number}`}, ${userId})`;
  }
}

export interface BillHead {
  origin: "online" | "counter"; user_id: number | null; enquiry_id: number | null; channel: string; customer_type: string; customer_name: string; phone: string; email: string; gstin: string;
  address: string; city: string; state: string; pincode: string; payment_mode: string; payment_status: string; remarks: string; created_by: number | null;
}

export async function createBill(tx: Tx, kind: "quotation" | "invoice", h: BillHead, lines: Line[], status: string) {
  if (!lines.length) fail(400, "Add at least one item.");
  const number = await nextNumber(tx, kind);
  const sums = lines.map(totals);
  const [b] = await tx`insert into bills (number, kind, status, origin, user_id, enquiry_id, channel, customer_type, customer_name, phone, email, gstin, address, city, state, pincode, payment_mode, payment_status, remarks, created_by, tax_paise, total_paise)
    values (${number}, ${kind}, ${status}, ${h.origin}, ${h.user_id}, ${h.enquiry_id}, ${h.channel}, ${h.customer_type}, ${h.customer_name}, ${h.phone}, ${h.email}, ${h.gstin}, ${h.address}, ${h.city}, ${h.state}, ${h.pincode}, ${h.payment_mode}, ${h.payment_status}, ${h.remarks}, ${h.created_by}, ${sums.reduce((a, s) => a + s.tax, 0)}, ${sums.reduce((a, s) => a + s.total, 0)}) returning id`;
  for (const [i, l] of lines.entries())
    await tx`insert into bill_items (bill_id, product_id, name, sku, hsn, category, qty, unit_price_paise, gst_rate, total_paise, tax_paise, unit_cost_paise)
      values (${b!.id}, ${l.product_id}, ${l.name}, ${l.sku}, ${l.hsn}, ${l.category}, ${l.qty}, ${l.unit_price_paise}, ${l.gst_rate}, ${sums[i]!.total}, ${sums[i]!.tax}, ${l.unit_cost_paise})`;
  if (kind === "invoice") await takeStock(tx, b!.id, number, h.created_by);
  return { id: b!.id as number, number, total_paise: sums.reduce((a, s) => a + s.total, 0) };
}

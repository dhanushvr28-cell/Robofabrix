import { useState } from "react";
import { label } from "../../shared/constants.ts";
import { qs, useApi } from "../api.ts";
import { day, inr, inr0, num } from "../format.ts";
import { Empty, PeriodPicker, startRange, State } from "../ui/kit.tsx";
import { Act, Head, Stats } from "./bits.tsx";
import { saveExcel } from "./excel.ts";

interface C { name: string; phone: string; email: string; city: string; orders: number; spent_paise: number; payment_mode: string; last_order: string; items: { name: string; qty: number }[] | null }
interface D { clients: C[]; split: { b2b: number; b2c: number; online: number; counter: number } }
const SORT = { spend: (a: C, b: C) => b.spent_paise - a.spent_paise, orders: (a: C, b: C) => b.orders - a.orders, recent: (a: C, b: C) => b.last_order.localeCompare(a.last_order), name: (a: C, b: C) => a.name.localeCompare(b.name) };

export default function Reports() {
  const [range, setRange] = useState(() => startRange("month")), r = useApi<D>(`/admin/reports${qs({ from: range.from, to: range.to })}`), [q, setQ] = useState(""), [sort, setSort] = useState<keyof typeof SORT>("spend"), d = r.data;
  const all = d?.clients ?? [], spent = all.reduce((a, c) => a + c.spent_paise, 0), orders = all.reduce((a, c) => a + c.orders, 0), rows = all.filter((c) => `${c.name} ${c.phone} ${c.email} ${c.city} ${c.items?.map((i) => i.name).join(" ")}`.toLowerCase().includes(q.toLowerCase())).sort(SORT[sort]);
  return (
    <>
      <Head title="Client and business report"><PeriodPicker value={range} onChange={setRange} /><button className="btn" onClick={() => window.print()}>Print or save as PDF</button><Act run={() => saveExcel("clients", rows, [["Client", (c) => c.name, 28], ["Phone", (c) => c.phone], ["Email", (c) => c.email, 26], ["City", (c) => c.city], ["Orders", (c) => c.orders], ["Total spent", (c) => c.spent_paise / 100], ["Average order", (c) => Math.round(c.spent_paise / c.orders) / 100], ["Last order", (c) => c.last_order]])}>Export Excel</Act></Head>
      <p className="print-only">{range.from ? `${day(range.from)} to ${day(range.to)}` : "All time"}</p>
      <State {...r} has={!!d} retry={r.reload}>{d && <>
        <Stats items={[{ label: "Sales", value: inr0(spent), note: "GST included", main: true }, { label: "Clients", value: num(all.length) }, { label: "Orders", value: num(orders) }, { label: "Average order", value: orders ? inr0(Math.round(spent / orders / 100) * 100) : inr0(0) }]} />
        <section className="panel"><h2>Where sales came from</h2><dl className="sums"><div><dt>Business customers (B2B)</dt><dd>{inr(d.split.b2b)}</dd></div><div><dt>Individual customers (B2C)</dt><dd>{inr(d.split.b2c)}</dd></div><div><dt>Placed on the website</dt><dd>{inr(d.split.online)}</dd></div><div><dt>Billed by the team</dt><dd>{inr(d.split.counter)}</dd></div></dl></section>
        <div className="filters no-print"><input type="search" aria-label="Search clients" placeholder="Name, phone, email, city or product" value={q} onChange={(e) => setQ(e.target.value)} /><select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORT)}><option value="spend">Highest spend</option><option value="orders">Most orders</option><option value="recent">Most recent</option><option value="name">Name</option></select></div>
        {rows.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Client</th><th className="n">Orders</th><th className="n">Total spent</th><th>Bought most</th><th>Paid by</th><th>Last order</th></tr></thead><tbody>{rows.map((c, i) => <tr key={i}><td>{c.name}<small>{[c.phone, c.city].filter(Boolean).join(", ")}</small></td><td className="n">{num(c.orders)}</td><td className="n">{inr(c.spent_paise)}<small>{inr(Math.round(c.spent_paise / c.orders / 100) * 100)} average</small></td><td>{c.items?.slice(0, 2).map((x) => <small key={x.name}>{x.name} × {x.qty}</small>)}</td><td>{c.payment_mode ? label(c.payment_mode) : ""}</td><td>{day(c.last_order)}</td></tr>)}</tbody></table></div> : <Empty>No clients in this period. Choose a longer one above.</Empty>}
      </>}</State>
    </>
  );
}

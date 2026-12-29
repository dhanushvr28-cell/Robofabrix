import { useState } from "react";
import { qs, useApi } from "../api.ts";
import { inr, inr0, num } from "../format.ts";
import { Empty, PeriodPicker, startRange, State } from "../ui/kit.tsx";
import { Act, Head, Stats } from "./bits.tsx";
import { saveExcel } from "./excel.ts";

interface Row { name: string; sku?: string; units: number; sales: number; ecommerce: number; academic: number; cogs: number; no_cost: number }
interface D { totals: { sales: number; gst: number; ecommerce: number; academic: number; cogs: number; wastage: number; net: number; no_cost: number; stock_value: number }; categories: Row[]; products: Row[]; unsold: { name: string; sku: string; category: string; stock: number; value_paise: number }[] }
type Key = "name" | "units" | "sales" | "cogs" | "margin" | "pct";
const val = (r: Row, k: Key) => (k === "margin" ? r.sales - r.cogs : k === "pct" ? (r.sales ? (r.sales - r.cogs) / r.sales : 0) : r[k]);
const pct = (r: Row) => (r.sales ? `${Math.round(val(r, "pct") as number * 1000) / 10}%` : "");

export default function Pnl() {
  const [range, setRange] = useState(() => startRange("fy")), r = useApi<D>(`/admin/pnl${qs({ from: range.from, to: range.to })}`), [tab, setTab] = useState<"categories" | "products" | "unsold">("categories"), [q, setQ] = useState(""), [sort, setSort] = useState<[Key, 1 | -1]>(["sales", -1]);
  const t = r.data?.totals, has = (n: string) => n.toLowerCase().includes(q.toLowerCase());
  const rows = tab === "unsold" ? [] : (r.data?.[tab] ?? []).filter((x) => has(x.name + (x.sku ?? ""))).sort((a, b) => { const x = val(a, sort[0]), y = val(b, sort[0]); return (x < y ? -1 : x > y ? 1 : 0) * sort[1]; }), unsold = (r.data?.unsold ?? []).filter((x) => has(x.name + x.sku));
  const th = (k: Key, l: string, n = true) => <th className={n ? "n" : ""} aria-sort={sort[0] === k ? (sort[1] === 1 ? "ascending" : "descending") : undefined}><button onClick={() => setSort([k, sort[0] === k ? (sort[1] * -1) as 1 | -1 : k === "name" ? 1 : -1])}>{l}{sort[0] === k ? (sort[1] === 1 ? " ▲" : " ▼") : ""}</button></th>;
  return (
    <>
      <Head title="Profit and loss"><PeriodPicker value={range} onChange={setRange} /><Act run={async () => { if (r.data) await saveExcel("profit-and-loss", r.data.products, [["Product", (x) => x.name, 40], ["SKU", (x) => x.sku], ["Units", (x) => x.units], ["Sales before GST", (x) => x.sales / 100], ["E-commerce", (x) => x.ecommerce / 100], ["Academic", (x) => x.academic / 100], ["Purchase cost", (x) => x.cogs / 100], ["Margin", (x) => (x.sales - x.cogs) / 100], ["Margin %", pct]]); }}>Export Excel</Act></Head>
      <State {...r} has={!!r.data} retry={r.reload}>{t && <>
        <Stats items={[{ label: "Net profit", value: <span className={t.net < 0 ? "bad" : ""}>{inr0(t.net)}</span>, main: true, note: t.sales - t.gst > 0 ? `${Math.round((t.net / (t.sales - t.gst)) * 1000) / 10}% of sales before GST` : undefined }, { label: "E-commerce sales", value: inr0(t.ecommerce), note: "Before GST" }, { label: "Academic sales", value: inr0(t.academic), note: "Before GST" }, { label: "Unsold stock at cost", value: inr0(t.stock_value), note: "An asset, not a loss" }]} />
        <section className="panel"><h2>How the profit is worked out</h2><dl className="sums"><div><dt>Sales, GST included</dt><dd>{inr(t.sales)}</dd></div><div><dt>Less GST collected</dt><dd>−{inr(t.gst)}</dd></div><div><dt>Less purchase cost of what was sold</dt><dd>−{inr(t.cogs)}</dd></div><div><dt>Less damaged and wasted stock</dt><dd>−{inr(t.wastage)}</dd></div><div className="grand"><dt>Net profit</dt><dd>{inr(t.net)}</dd></div></dl><p className="note">Rent, salaries and other running costs aren't recorded here.</p>{t.no_cost > 0 && <p className="warn">{t.no_cost} sold {t.no_cost === 1 ? "line has" : "lines have"} no purchase price, so this profit is too high. Add prices under Inventory, “No purchase price”.</p>}</section>
        <div className="tabs" role="tablist">{([["categories", `By category (${r.data!.categories.length})`], ["products", `By product (${r.data!.products.length})`], ["unsold", `Not sold in this period (${r.data!.unsold.length})`]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}<span className="push" /><input type="search" aria-label="Find in this table" placeholder="Find" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {tab === "unsold" ? (unsold.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Product</th><th>Category</th><th className="n">In stock</th><th className="n">Value at cost</th></tr></thead><tbody>{unsold.map((u) => <tr key={u.sku}><td>{u.name}<small>{u.sku}</small></td><td>{u.category}</td><td className="n">{num(u.stock)}</td><td className="n">{inr(u.value_paise)}</td></tr>)}</tbody></table></div> : <Empty>Everything in stock sold at least once.</Empty>)
          : rows.length ? <div className="table-wrap"><table className="table"><thead><tr>{th("name", tab === "products" ? "Product" : "Category", false)}{th("units", "Units")}{th("sales", "Sales before GST")}<th className="n">E-commerce</th><th className="n">Academic</th>{th("cogs", "Purchase cost")}{th("margin", "Margin")}{th("pct", "Margin %")}</tr></thead><tbody>{rows.map((x) => <tr key={x.name + x.sku}><td>{x.name}{x.sku && <small>{x.sku}</small>}</td><td className="n">{num(x.units)}</td><td className="n">{inr(x.sales)}</td><td className="n">{x.ecommerce ? inr(x.ecommerce) : ""}</td><td className="n">{x.academic ? inr(x.academic) : ""}</td><td className="n">{x.no_cost ? <span className="warn">Incomplete</span> : inr(x.cogs)}</td><td className="n">{inr(x.sales - x.cogs)}</td><td className="n">{x.no_cost ? <span className="warn">Unknown</span> : pct(x)}</td></tr>)}</tbody></table></div> : <Empty>No sales in this period.</Empty>}
      </>}</State>
    </>
  );
}

import { useState } from "react";
import { Link } from "react-router";
import { qs, useApi } from "../api.ts";
import { day, inr, inr0, num } from "../format.ts";
import { useSession } from "../session.tsx";
import { Empty, PeriodPicker, startRange, State } from "../ui/kit.tsx";
import { Bars, Columns, Head, Stats } from "./bits.tsx";

interface Dash { sales: { sales_paise: number; bills: number } | null; components: { name: string; sku: string; qty: number; total_paise: number }[]; days: { day: string; total_paise: number }[] }

function trend(days: Dash["days"], from?: string, to?: string) {
  if (!days.length) return [];
  const a = from ?? days[0]!.day, b = to ?? days.at(-1)!.day, by = new Map<string, number>(), span = (Date.parse(b) - Date.parse(a)) / 864e5, monthly = span > 62;
  for (let t = Date.parse(a); t <= Date.parse(b); t += 864e5) { const k = new Date(t).toISOString().slice(0, monthly ? 7 : 10); if (!by.has(k)) by.set(k, 0); }
  for (const d of days) { const k = d.day.slice(0, monthly ? 7 : 10); by.set(k, (by.get(k) ?? 0) + d.total_paise); }
  return [...by].map(([key, value]) => ({ key, value, label: monthly ? new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }) : day(key).replace(/ \d{4}$/, "") }));
}

export function Dashboard() {
  const { me, can } = useSession(), [range, setRange] = useState(() => startRange("30d")), r = useApi<Dash>(`/admin/dashboard${qs({ from: range.from, to: range.to })}`), [find, setFind] = useState("");
  const d = r.data, units = d?.components.reduce((a, c) => a + c.qty, 0) ?? 0, shown = d?.components.filter((c) => (c.name + c.sku).toLowerCase().includes(find.toLowerCase())) ?? [];
  const share = d ? [...d.components.slice(0, 7).map((c) => ({ name: c.name, value: c.qty, extra: inr(c.total_paise) })), ...(d.components.length > 7 ? [{ name: `${d.components.length - 7} others`, value: d.components.slice(7).reduce((a, c) => a + c.qty, 0) }] : [])] : [];
  const cols = d?.sales ? trend(d.days, range.from, range.to) : [];
  const quick = ([["inventory", "/admin/inventory?do=stock", "Add stock"], ["bills", "/admin/bills/new", "Create a bill"], ["enquiries", "/admin/enquiries?do=add", "Add an enquiry"], ["tasks", "/admin/tasks", "See tasks"]] as const).filter(([m]) => can(m));
  return (
    <>
      <Head title="Dashboard">{d?.sales !== null && <PeriodPicker value={range} onChange={setRange} />}</Head>
      <State {...r} has={!!d} retry={r.reload}>
        {d && !d.sales && <Empty>Welcome, {me?.name}. Choose a section from the menu to start.</Empty>}
        {d?.sales && <>
          <Stats items={[{ label: "Total sales", value: inr0(d.sales.sales_paise), note: "GST included", main: true }, { label: "Bills", value: num(d.sales.bills) }, { label: "Units sold", value: num(units) }, { label: "Different parts sold", value: num(d.components.length) }]} />
          {d.sales.bills === 0 ? <Empty>No sales in this period. Choose a longer one above.</Empty> : <>
            {cols.length > 1 && <section className="panel"><h2>Sales over time</h2><Columns rows={cols} /></section>}
            <div className="split">
              <section className="panel"><div className="panel-head"><h2>Parts sold</h2><input type="search" aria-label="Find a part" placeholder="Find a part" value={find} onChange={(e) => setFind(e.target.value)} /></div>
                <div className="table-wrap tall"><table className="table"><thead><tr><th>Part</th><th className="n">Units</th><th className="n">Sales</th></tr></thead><tbody>{shown.map((c) => <tr key={c.name + c.sku}><td>{c.name}<small>{c.sku}</small></td><td className="n">{num(c.qty)}</td><td className="n">{inr(c.total_paise)}</td></tr>)}</tbody></table>{!shown.length && <Empty>No part matches.</Empty>}</div></section>
              <section className="panel"><h2>Share of units sold</h2><Bars rows={share} unit="units" /></section>
            </div>
          </>}
        </>}
        {quick.length > 0 && <nav className="quick" aria-label="Quick actions">{quick.map(([m, to, l]) => <Link key={m} to={to} className="btn">{l}</Link>)}</nav>}
      </State>
    </>
  );
}

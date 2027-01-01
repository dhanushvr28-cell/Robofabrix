import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { INVOICE_STATUS, label } from "../../shared/constants.ts";
import { qs, useApi, useDebounced } from "../api.ts";
import { day, inr, inr0 } from "../format.ts";
import { Empty, Pager, PeriodPicker, startRange, State, Status } from "../ui/kit.tsx";
import { Act, Head, Stats } from "./bits.tsx";
import { allPages, saveExcel } from "./excel.ts";

interface B { id: number; number: string; kind: string; origin: string; bill_date: string; customer_name: string; customer_type: string; gstin: string; phone: string; city: string; total_paise: number; status: string; payment_status: string; payment_mode: string; payment_ref: string; channel: string; enquiry: string | null; made_by: string }
interface L { items: B[]; page: number; pages: number; summary: { sales_paise: number; due_paise: number; quoted_paise: number; reversed_paise: number; margin_paise: number | null } }

export default function Bills() {
  const [sp, setSp] = useSearchParams(), status = sp.get("status") ?? "", [q, setQ] = useState(""), search = useDebounced(q), [type, setType] = useState(""), payment = sp.get("payment") ?? "", put = (d: Record<string, string>) => setSp(Object.fromEntries(Object.entries({ status, payment, ...d }).filter(([, v]) => v))), setPayment = (v: string) => put({ payment: v }), [range, setRange] = useState(() => startRange("all")), [page, setPage] = useState(1);
  const path = (p: number, size?: number) => `/admin/bills${qs({ search, status, type, payment, from: range.from, to: range.to, page: p, size })}`, r = useApi<L>(path(page)), s = r.data?.summary;
  useEffect(() => setPage(1), [search, status, type, payment, range]);
  return (
    <>
      <Head title="Bills and orders"><Link className="btn btn-main" to="/admin/bills/new">Create bill</Link></Head>
      {s && <Stats items={[{ label: "Sales", value: inr0(s.sales_paise), main: true }, ...(s.margin_paise !== null ? [{ label: "Profit before wastage", value: inr0(s.margin_paise), note: "After GST and purchase cost" }] : []), { label: "Still to collect", value: inr0(s.due_paise), onClick: () => setPayment(payment === "unpaid" ? "" : "unpaid"), on: payment === "unpaid" }, { label: "Open quotations", value: inr0(s.quoted_paise), onClick: () => put({ status: status === "quotation" ? "" : "quotation" }), on: status === "quotation" }, { label: "Cancelled or refunded", value: inr0(s.reversed_paise) }]} />}
      <div className="filters"><PeriodPicker value={range} onChange={setRange} /><input type="search" aria-label="Search bills" placeholder="Customer, bill number, GSTIN or phone" value={q} onChange={(e) => setQ(e.target.value)} /><select aria-label="Status" value={status} onChange={(e) => put({ status: e.target.value })}><option value="">All statuses</option>{["quotation", ...INVOICE_STATUS].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select><select aria-label="Payment" value={payment} onChange={(e) => setPayment(e.target.value)}><option value="">Any payment</option><option value="check">Payment to check</option><option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="refunded">Refunded</option></select><select aria-label="Customer type" value={type} onChange={(e) => setType(e.target.value)}><option value="">B2B and B2C</option><option value="b2b">B2B</option><option value="b2c">B2C</option></select>
        <span className="push" /><Act run={async () => saveExcel("bills", await allPages<B>((p) => path(p, 1000)), [["Number", (b) => b.number], ["Type", (b) => label(b.kind)], ["Date", (b) => b.bill_date], ["Customer", (b) => b.customer_name, 28], ["B2B or B2C", (b) => label(b.customer_type)], ["GSTIN", (b) => b.gstin, 20], ["Phone", (b) => b.phone], ["City", (b) => b.city], ["Channel", (b) => label(b.channel)], ["Status", (b) => label(b.status)], ["Payment", (b) => label(b.payment_status)], ["Paid by", (b) => (b.payment_mode ? label(b.payment_mode) : "")], ["Total", (b) => b.total_paise / 100], ["Made by", (b) => b.made_by, 20]])}>Export Excel</Act></div>
      <State {...r} has={!!r.data} retry={r.reload}>
        {r.data?.items.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Bill</th><th>Customer</th><th>Channel</th><th className="n">Amount</th><th>Status</th><th>Payment</th><th>Made by</th></tr></thead>
          <tbody>{r.data.items.map((b) => <tr key={b.id}><td><Link to={`/admin/bills/${b.id}`}>{b.number}</Link><small>{day(b.bill_date)}</small></td><td>{b.customer_name}<small>{[label(b.customer_type), b.phone, b.city].filter(Boolean).join(", ")}</small></td><td>{label(b.channel)}{b.enquiry && <small>{b.enquiry}</small>}</td><td className="n">{inr(b.total_paise)}</td><td><Status v={b.status}>{label(b.status)}</Status></td><td>{b.kind === "invoice" && <><Status v={b.payment_ref && b.payment_status === "unpaid" ? "new" : b.payment_status}>{b.payment_ref && b.payment_status === "unpaid" ? "To check" : label(b.payment_status)}</Status>{b.payment_mode && <small>{label(b.payment_mode)}</small>}</>}</td><td>{b.made_by}</td></tr>)}</tbody></table></div> : <Empty>No bills match these filters.</Empty>}
        {r.data && <Pager {...r.data} onPage={setPage} />}
      </State>
    </>
  );
}

import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { CHANNELS, ENQUIRY_STATUS, label, SOURCES } from "../../shared/constants.ts";
import { del, patch, post, qs, useApi, useDebounced } from "../api.ts";
import { day, inr, inr0, num, toPaise, toRupees } from "../format.ts";
import { useSession } from "../session.tsx";
import { Area, Confirm, Dialog, Empty, Form, Input, Pager, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Act, Head, Stats } from "./bits.tsx";
import { allPages, saveExcel } from "./excel.ts";

interface E { id: number; code: string; enquiry_date: string; customer_name: string; phone: string; email: string; city: string; channel: string; source: string; customer_type: string; gstin: string; status: string; value_paise: number; message: string; remarks: string; drop_reason: string; assigned_to: number | null; assignee: string | null; bills: { id: number; number: string; payment_status: string }[] | null }
interface L { items: E[]; total: number; page: number; pages: number; summary: { total: number; active: number; pipeline_paise: number; approved: number; working: number; dropped: number } }
const opts = (a: readonly string[]) => a.map((v) => [v, label(v)] as const);

function EnquiryDialog({ e, channel, onClose, onDone }: { e?: E; channel?: string; onClose: () => void; onDone: () => void }) {
  const team = useApi<{ id: number; name: string }[]>("/admin/team"), toast = useToast(), { can } = useSession();
  const [f, setF] = useState({ customer_name: e?.customer_name ?? "", phone: e?.phone ?? "", email: e?.email ?? "", city: e?.city ?? "", channel: e?.channel ?? channel ?? "ecommerce", source: e?.source ?? "phone", customer_type: e?.customer_type ?? "b2c", gstin: e?.gstin ?? "", value: toRupees(e?.value_paise ?? 0), message: e?.message ?? "", remarks: e?.remarks ?? "", assigned: String(e?.assigned_to ?? ""), status: e?.status ?? "new", drop_reason: e?.drop_reason ?? "" }), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  return (
    <Dialog title={e ? `Enquiry ${e.code}` : "Add an enquiry"} wide onClose={onClose}>
      <Form action={e ? "Save enquiry" : "Add enquiry"} onCancel={onClose} extra={e && can("bills") && e.status !== "dropped" ? <Link className="link" to={`/admin/bills/new?enquiry=${e.id}&name=${encodeURIComponent(e.customer_name)}&phone=${encodeURIComponent(e.phone)}&channel=${e.channel}&type=${e.customer_type}`}>Make a quotation or bill</Link> : undefined} onSubmit={async () => {
        const { value, assigned, status, drop_reason, ...rest } = f, data = { ...rest, value_paise: toPaise(value), assigned_to: assigned ? Number(assigned) : null };
        if (e) await patch(`/admin/enquiries/${e.id}`, { ...data, status, drop_reason }); else await post("/admin/enquiries", data);
        toast(e ? "Enquiry saved" : "Enquiry added"); onDone(); onClose();
      }}>
        <Input label="Customer" value={f.customer_name} onChange={set("customer_name")} required /><Input label="Phone" value={f.phone} onChange={set("phone")} type="tel" /><Input label="Email" value={f.email} onChange={set("email")} type="email" /><Input label="City" value={f.city} onChange={set("city")} />
        <Select label="Channel" value={f.channel} onChange={set("channel")} options={opts(CHANNELS)} /><Select label="Came through" value={f.source} onChange={set("source")} options={opts(SOURCES)} /><Select label="Customer type" value={f.customer_type} onChange={set("customer_type")} options={[["b2c", "B2C, a person"], ["b2b", "B2B, a business or college"]]} />{f.customer_type === "b2b" && <Input label="GSTIN" value={f.gstin} onChange={set("gstin")} maxLength={15} />}
        <Input label="Expected value (₹)" type="number" min={0} step="0.01" value={f.value} onChange={set("value")} /><Select label="Assigned to" value={f.assigned} onChange={set("assigned")} options={[["", "Nobody yet"], ...(team.data ?? []).map((t) => [String(t.id), t.name] as const)]} />
        {e && <Select label="Status" value={f.status} onChange={set("status")} options={opts(ENQUIRY_STATUS)} />}{f.status === "dropped" && <Input label="Why was it dropped?" value={f.drop_reason} onChange={set("drop_reason")} maxLength={300} />}
        <Area label="What they asked for" value={f.message} onChange={set("message")} maxLength={2000} /><Area label="Remarks for the team" value={f.remarks} onChange={set("remarks")} maxLength={2000} />
      </Form>
    </Dialog>
  );
}

export default function Enquiries({ channel, dropped }: { channel?: string; dropped?: boolean }) {
  const { me } = useSession(), toast = useToast(), [sp, setSp] = useSearchParams(), status = sp.get("status") ?? "", [q, setQ] = useState(sp.get("search") ?? ""), search = useDebounced(q), [source, setSource] = useState(""), [page, setPage] = useState(1), [edit, setEdit] = useState<E | true | null>(sp.get("do") === "add" ? true : null), [gone, setGone] = useState<E | null>(null);
  const path = (p: number, size?: number) => `/admin/enquiries${qs({ search, status, channel, source, dropped: dropped ? 1 : "", page: p, size })}`, r = useApi<L>(path(page)), s = r.data?.summary, setStatus = (v: string) => setSp(v ? { status: v } : {}), done = () => void r.reload();
  const urlSearch = sp.get("search");
  useEffect(() => { if (urlSearch !== null) setQ(urlSearch); }, [urlSearch]);
  useEffect(() => setPage(1), [search, status, source]);
  return (
    <>
      <Head title={dropped ? "Dropped enquiries" : channel ? `${label(channel)} enquiries` : "Enquiries"}>{!dropped && <button className="btn btn-main" onClick={() => setEdit(true)}>Add enquiry</button>}</Head>
      {s && !dropped && !channel && <Stats items={[{ label: "All enquiries", value: num(s.total), note: `${num(s.active)} active` }, { label: "Value of active enquiries", value: inr0(s.pipeline_paise), main: true }, { label: "Approved or completed", value: num(s.approved) }, { label: "Being built or tested", value: num(s.working) }, { label: "Dropped", value: num(s.dropped) }]} />}
      <div className="filters"><input type="search" aria-label="Search enquiries" placeholder="Customer, phone, enquiry ID, city or remarks" value={q} onChange={(e) => setQ(e.target.value)} />{!dropped && <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{opts(ENQUIRY_STATUS.filter((x) => x !== "dropped")).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}<select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)}><option value="">All sources</option>{opts(SOURCES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <span className="push" /><Act run={async () => saveExcel("enquiries", await allPages<E>((p) => path(p, 1000)), [["Enquiry", (e) => e.code], ["Date", (e) => e.enquiry_date], ["Customer", (e) => e.customer_name, 28], ["Phone", (e) => e.phone], ["Email", (e) => e.email, 26], ["City", (e) => e.city], ["Channel", (e) => label(e.channel)], ["Source", (e) => label(e.source)], ["Type", (e) => label(e.customer_type)], ["Status", (e) => label(e.status)], ["Value", (e) => e.value_paise / 100], ["Assigned to", (e) => e.assignee], ["Asked for", (e) => e.message, 50], ["Remarks", (e) => e.remarks, 40], ["Drop reason", (e) => e.drop_reason, 30]])}>Export Excel</Act></div>
      <State {...r} has={!!r.data} retry={r.reload}>
        {r.data?.items.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Enquiry</th><th>Customer</th><th>Asked for</th><th>Channel</th><th className="n">Value</th><th>Status</th><th>{dropped ? "Reason" : "Assigned to"}</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{r.data.items.map((e) => <tr key={e.id}><td><button className="link" onClick={() => setEdit(e)}>{e.code}</button><small>{day(e.enquiry_date)}</small></td><td>{e.customer_name}<small>{[e.phone, e.city].filter(Boolean).join(", ")}</small></td><td className="clip" title={e.message}>{e.message}</td><td>{label(e.channel)}<small>{label(e.source)}, {label(e.customer_type)}</small></td><td className="n">{e.value_paise ? inr(e.value_paise) : ""}</td><td><Status v={e.status}>{label(e.status)}</Status>{e.bills?.map((b) => <small key={b.id}><Link to={`/admin/bills/${b.id}`}>{b.number}</Link></small>)}</td><td>{dropped ? e.drop_reason : (e.assignee ?? "Nobody yet")}</td>
            <td className="acts">{dropped && <Act run={async () => { await patch(`/admin/enquiries/${e.id}`, { status: "contacted", drop_reason: "" }); toast(`${e.code} is active again`); done(); }}>Reopen</Act>}<button className="icon" aria-label={`Edit ${e.code}`} onClick={() => setEdit(e)}><Pencil size={17} /></button>{me?.role === "admin" && <button className="icon" aria-label={`Delete ${e.code}`} onClick={() => setGone(e)}><Trash2 size={17} /></button>}</td></tr>)}</tbody></table></div> : <Empty>{dropped ? "No dropped enquiries." : "No enquiries match these filters."}</Empty>}
        {r.data && <Pager {...r.data} onPage={setPage} />}
      </State>
      {edit && <EnquiryDialog e={edit === true ? undefined : edit} channel={channel} onClose={() => setEdit(null)} onDone={done} />}
      {gone && <Confirm title={`Delete enquiry ${gone.code}?`} text="This can't be undone. To keep a record, mark it as dropped instead." action="Delete enquiry" onClose={() => setGone(null)} onYes={async () => { await del(`/admin/enquiries/${gone.id}`); toast("Enquiry deleted"); done(); }} />}
    </>
  );
}

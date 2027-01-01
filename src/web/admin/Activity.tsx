import { useEffect, useState } from "react";
import { qs, useApi } from "../api.ts";
import { stamp } from "../format.ts";
import { Empty, Pager, PeriodPicker, startRange, State } from "../ui/kit.tsx";
import { Head } from "./bits.tsx";

interface A { id: number; action: string; entity: string; entity_id: string; detail: Record<string, unknown>; created_at: string; by: string; role: string }
const ROLE: Record<string, string> = { admin: "Admin", technician: "Technician", employee: "Employee", customer: "Customer" };
export default function Activity() {
  const team = useApi<{ id: number; name: string; role: string }[]>("/admin/staff"), [person, setPerson] = useState(""), [role, setRole] = useState(""), [range, setRange] = useState(() => startRange("all")), [page, setPage] = useState(1);
  const r = useApi<{ items: A[]; page: number; pages: number }>(`/admin/audit${qs({ person, role, from: range.from, to: range.to, page })}`);
  useEffect(() => setPage(1), [person, role, range]);
  return <><Head title="Activity log" /><p className="lead">Who changed what, and when. Nobody can edit this list.</p>
    <div className="filters"><select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}><option value="">Everyone</option><option value="technician">Technicians</option><option value="admin">Admins</option><option value="employee">Employees</option></select><select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Any person</option>{team.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><PeriodPicker value={range} onChange={setRange} /></div>
    <State {...r} has={!!r.data} retry={r.reload}>{r.data?.items.length ? <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>{r.data.items.map((a) => <tr key={a.id}><td>{stamp(a.created_at)}</td><td>{a.by}{a.role && <small>{ROLE[a.role]}</small>}</td><td>{a.action[0]!.toUpperCase() + a.action.slice(1)}{a.action.includes(a.entity) || /^(stock|payment|repair)/.test(a.action) ? "" : ` ${a.entity}`}</td><td>{Object.entries(a.detail).map(([k, v]) => `${k.replace("_paise", "").replaceAll("_", " ")}: ${k.endsWith("_paise") ? `₹${Number(v) / 100}` : String(v)}`).join(", ") || a.entity_id}</td></tr>)}</tbody></table></div> : <Empty>No changes match.</Empty>}{r.data && <Pager {...r.data} onPage={setPage} />}</State></>;
}

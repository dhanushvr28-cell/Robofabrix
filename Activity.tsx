import { useApi } from "../api.ts";
import { stamp } from "../format.ts";
import { Empty, State } from "../ui/kit.tsx";
import { Head } from "./bits.tsx";

interface A { id: number; action: string; entity: string; entity_id: string; detail: Record<string, unknown>; created_at: string; by: string }
export default function Activity() {
  const r = useApi<A[]>("/admin/audit");
  return <><Head title="Activity log" /><p className="lead">The last 300 changes made by your team. This list can't be edited here.</p><State {...r} has={!!r.data} retry={r.reload}>{r.data?.length ? <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>{r.data.map((a) => <tr key={a.id}><td>{stamp(a.created_at)}</td><td>{a.by}</td><td>{a.action[0]!.toUpperCase() + a.action.slice(1)}{a.action.includes(a.entity) || a.action.startsWith("stock") ? "" : ` ${a.entity}`}</td><td>{Object.entries(a.detail).map(([k, v]) => `${k.replace("_paise", "").replaceAll("_", " ")}: ${k.endsWith("_paise") ? `₹${Number(v) / 100}` : String(v)}`).join(", ") || a.entity_id}</td></tr>)}</tbody></table></div> : <Empty>No changes recorded yet.</Empty>}</State></>;
}

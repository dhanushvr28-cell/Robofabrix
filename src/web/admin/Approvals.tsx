import { useState } from "react";
import { post, useApi } from "../api.ts";
import { inr, stamp } from "../format.ts";
import { CHECK_STATUS, Found, type Check } from "../tech/Checks.tsx";
import { Dialog, Empty, Form, Input, State, Status, useToast } from "../ui/kit.tsx";
import { Act, Head } from "./bits.tsx";

const KIND = { stock: "Stock count", price: "Price change", restock: "Restock" };
/** What the technicians found. Approving a count or a price changes the shop straight away. */
export default function Approvals() {
  const r = useApi<Check[]>("/admin/checks"), toast = useToast(), [no, setNo] = useState<Check | null>(null), [why, setWhy] = useState(""), wait = r.data?.filter((k) => k.status === "pending") ?? [], past = r.data?.filter((k) => k.status !== "pending") ?? [];
  const yes = async (k: Check) => { await post(`/admin/checks/${k.id}/decide`, { approve: true }); toast({ stock: `${k.name}: stock corrected`, price: `${k.name} now costs ${inr(k.proposed)}`, restock: "Restock approved. Record the parts under Inventory when they arrive." }[k.kind]); await r.reload(); };
  return <>
    <Head title="Approvals" /><p className="lead">What your technicians found on the shelf and in the market. Nothing changes in the shop until you approve it.</p>
    <State {...r} has={!!r.data} retry={r.reload}>
      {wait.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Request</th><th>Part</th><th>Found</th><th>Note</th><th>By</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{wait.map((k) => <tr key={k.id}><td>{KIND[k.kind]}<small>{stamp(k.created_at)}</small></td><td>{k.name}<small>{k.sku}</small></td><td><Found k={k} />{k.kind === "price" && !!k.cost_paise && k.proposed < k.cost_paise && <small className="bad">Below your purchase price of {inr(k.cost_paise)}</small>}</td><td>{k.note}</td><td>{k.by}</td><td className="acts"><Act className="btn btn-main" run={() => yes(k)}>Approve</Act><button className="btn" onClick={() => { setWhy(""); setNo(k); }}>Turn down</button></td></tr>)}</tbody></table></div> : <Empty>Nothing is waiting for you.</Empty>}
      {past.length > 0 && <section className="group"><h2>Earlier checks</h2><div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Part</th><th>Found</th><th>Note</th><th>By</th><th>Result</th></tr></thead><tbody>{past.map((k) => <tr key={k.id}><td>{stamp(k.created_at)}<small>{KIND[k.kind]}</small></td><td>{k.name}<small>{k.sku}</small></td><td><Found k={k} /></td><td>{k.note}</td><td>{k.by}</td><td><Status v={CHECK_STATUS[k.status]![0]}>{CHECK_STATUS[k.status]![1]}</Status>{(k.decided_by || k.decision_note) && <small>{[k.decided_by, k.decision_note].filter(Boolean).join(": ")}</small>}</td></tr>)}</tbody></table></div></section>}
    </State>
    {no && <Dialog title="Turn down this request?" onClose={() => setNo(null)}><Form action="Turn down" onCancel={() => setNo(null)} onSubmit={async () => { await post(`/admin/checks/${no.id}/decide`, { approve: false, note: why }); toast("Request turned down"); setNo(null); await r.reload(); }}><Input label={`Tell ${no.by ?? "the technician"} why`} value={why} onChange={setWhy} required maxLength={300} wide /></Form></Dialog>}
  </>;
}

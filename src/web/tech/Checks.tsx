import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type { ModelKind } from "../../shared/constants.ts";
import { post, qs, useApi, useDebounced } from "../api.ts";
import { inr, num, stamp, toPaise, toRupees } from "../format.ts";
import { Act, Head } from "../admin/bits.tsx";
import { Dialog, Empty, Form, Input, Pager, State, Status, useToast } from "../ui/kit.tsx";
import { Picture } from "../ui/Picture.tsx";

interface Seen { at: string; found: number; by: string | null }
interface P { id: number; sku: string; name: string; image_key: string | null; model: ModelKind | ""; price_paise: number; stock: number; low_stock_at: number; quote_only: boolean; published: boolean; counted: Seen | null; priced: Seen | null; pending: string[] }
type Kind = "stock" | "price" | "restock";
const TITLE: Record<Kind, string> = { stock: "Count the stock", price: "Check the market price", restock: "Ask to restock" };

function CheckDialog({ p, kind, onClose, onDone }: { p: P; kind: Kind; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ found: "", proposed: toRupees(p.price_paise), source: "", note: "" }), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v })), toast = useToast(), off = kind === "stock" && f.found !== "" && Number(f.found) !== p.stock;
  return <Dialog title={TITLE[kind]} onClose={onClose}>
    <div className="picked"><span>{p.name}<small>{p.sku}. {kind === "price" ? `Our price is ${inr(p.price_paise)}` : `The system says ${num(p.stock)}`}</small></span></div>
    <Form action={kind === "stock" ? "Save count" : kind === "price" ? "Save price check" : "Send request"} onCancel={onClose} onSubmit={async () => {
      const base = { kind, product_id: p.id, note: f.note };
      const r = await post<{ status: string }>("/tech/checks", kind === "price" ? { ...base, found: toPaise(f.found), proposed: toPaise(f.proposed), source: f.source } : { ...base, found: Number(f.found) });
      toast(r.status === "ok" ? "Saved. It matches, so nothing needs to change." : "Sent to the admin for approval"); onDone(); onClose();
    }}>
      {kind === "stock" && <><Input label="How many are on the shelf?" type="number" min={0} step={1} value={f.found} onChange={set("found")} required autoFocus /><Input label={off ? "Why is it different?" : "Note (optional)"} value={f.note} onChange={set("note")} required={off} maxLength={300} placeholder="Two broken, found behind the box" /></>}
      {kind === "price" && <><Input label="Market price (₹)" type="number" min={0.01} step="0.01" value={f.found} onChange={set("found")} required autoFocus /><Input label="What should ours be? (₹)" type="number" min={0.01} step="0.01" value={f.proposed} onChange={set("proposed")} required hint="Leave it as it is if our price is right" /><Input label="Where did you see it?" value={f.source} onChange={set("source")} required maxLength={200} wide placeholder="Shop name or website" /><Input label="Note (optional)" value={f.note} onChange={set("note")} maxLength={300} wide /></>}
      {kind === "restock" && <><Input label="How many do we need?" type="number" min={1} step={1} value={f.found} onChange={set("found")} required autoFocus /><Input label="Note (optional)" value={f.note} onChange={set("note")} maxLength={300} /></>}
    </Form></Dialog>;
}

const When = ({ s, money }: { s: Seen | null; money?: boolean }) => (s ? <>{money ? inr(s.found) : num(s.found)}<small>{stamp(s.at)}{s.by && `, ${s.by}`}</small></> : <span className="warn">Never</span>);

export function StockAndPrices() {
  const [sp, setSp] = useSearchParams(), show = sp.get("show") ?? "", [q, setQ] = useState(""), search = useDebounced(q), [page, setPage] = useState(1), r = useApi<{ items: P[]; page: number; pages: number }>(`/tech/products${qs({ search, show, page })}`), [open, setOpen] = useState<{ p: P; kind: Kind } | null>(null);
  useEffect(() => setPage(1), [search, show]);
  return <>
    <Head title="Stock and prices" />
    <div className="filters"><input type="search" aria-label="Search parts" placeholder="Name or SKU" value={q} onChange={(e) => setQ(e.target.value)} /><select aria-label="Show" value={show} onChange={(e) => setSp(e.target.value ? { show: e.target.value } : {})}><option value="">All parts</option><option value="out">Out of stock</option><option value="low">Running low</option><option value="uncounted">Not counted in 30 days</option><option value="unpriced">Price not checked in 30 days</option></select></div>
    <State {...r} has={!!r.data} retry={r.reload}>
      {r.data?.items.length ? <div className="table-wrap cards-sm"><table className="table"><thead><tr><th className="pic">Photo</th><th>Part</th><th className="n">In stock</th><th>Last count</th><th className="n">Our price</th><th>Last market price</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{r.data.items.map((p) => { const st = p.stock === 0 ? "out" : p.stock <= p.low_stock_at ? "low" : "in"; return (
        <tr key={p.id}><td className="pic"><Picture {...p} still /></td><td>{p.name}<small>{p.sku}{!p.published && ", hidden from the shop"}</small>{p.pending.length > 0 && <small>Waiting for approval: {p.pending.join(", ")}</small>}</td><td className="n" data-l="In stock">{p.quote_only ? "Made to order" : <>{num(p.stock)}<small><Status v={st}>{{ out: "Out of stock", low: "Running low", in: "In stock" }[st]}</Status></small></>}</td><td data-l="Last count">{!p.quote_only && <When s={p.counted} />}</td><td className="n" data-l="Our price">{p.quote_only ? "On request" : inr(p.price_paise)}</td><td data-l="Market price"><When s={p.priced} money /></td>
          <td className="acts">{!p.quote_only && <button className="btn" disabled={p.pending.includes("stock")} onClick={() => setOpen({ p, kind: "stock" })}>Count</button>}{!p.quote_only && <button className="btn" disabled={p.pending.includes("price")} onClick={() => setOpen({ p, kind: "price" })}>Price</button>}{!p.quote_only && <button className="btn" disabled={p.pending.includes("restock")} onClick={() => setOpen({ p, kind: "restock" })}>Restock</button>}</td></tr>); })}</tbody></table></div> : <Empty>{show === "uncounted" || show === "unpriced" ? "All done. Everything here was checked in the past 30 days." : "No parts match."}</Empty>}
      {r.data && <Pager {...r.data} onPage={setPage} />}
    </State>
    {open && <CheckDialog {...open} onClose={() => setOpen(null)} onDone={() => void r.reload()} />}
  </>;
}

export interface Check { id: number; kind: Kind; was: number; found: number; proposed: number; source: string; note: string; status: string; created_at: string; decided_at: string | null; decision_note: string; product_id: number; name: string; sku: string; stock: number; price_paise: number; cost_paise?: number | null; by: string | null; decided_by: string | null }
export const CHECK_STATUS: Record<string, [tone: string, text: string]> = { ok: ["good", "Matches"], pending: ["gold", "Waiting for approval"], approved: ["completed", "Approved"], rejected: ["out", "Turned down"], withdrawn: ["", "Withdrawn"] };
/** One check in words: what the system said, and what was found. */
export const Found = ({ k }: { k: Check }) => (k.kind === "price" ? <>Ours {inr(k.was)}, market {inr(k.found)}{k.proposed !== k.was && <>, suggested <strong>{inr(k.proposed)}</strong></>}<small>Seen at {k.source}</small></> : k.kind === "stock" ? <>System {num(k.was)}, counted <strong>{num(k.found)}</strong></> : <>Has {num(k.was)}, needs <strong>{num(k.found)}</strong> more</>);

export function MyRequests() {
  const r = useApi<Check[]>("/tech/checks"), toast = useToast();
  return <>
    <Head title="My requests" /><p className="lead">Your counts, price checks and restock requests, and what the admin decided.</p>
    <State {...r} has={!!r.data} retry={r.reload}>{r.data?.length ? <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Part</th><th>What you found</th><th>Your note</th><th>Result</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{r.data.map((k) => <tr key={k.id}><td>{stamp(k.created_at)}</td><td>{k.name}<small>{k.sku}</small></td><td><Found k={k} /></td><td>{k.note}</td><td><Status v={CHECK_STATUS[k.status]![0]}>{CHECK_STATUS[k.status]![1]}</Status>{(k.decided_by || k.decision_note) && <small>{[k.decided_by, k.decision_note].filter(Boolean).join(": ")}</small>}</td><td className="acts">{k.status === "pending" && <Act run={async () => { await post(`/tech/checks/${k.id}/withdraw`); toast("Request withdrawn"); await r.reload(); }}>Withdraw</Act>}</td></tr>)}</tbody></table></div> : <Empty>You haven't recorded anything yet.</Empty>}</State>
  </>;
}

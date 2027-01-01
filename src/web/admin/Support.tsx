import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { label, PRIORITIES, REPAIR_STEPS, TICKET_KINDS, TICKET_LABEL, TICKET_STATUS } from "../../shared/constants.ts";
import { patch, post, qs, useApi, useDebounced } from "../api.ts";
import { inr, num, stamp } from "../format.ts";
import { useSession } from "../session.tsx";
import { Area, Check, Empty, Form, Input, Pager, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Thread, type Message } from "../ui/Thread.tsx";
import { Act, Head, Stats } from "./bits.tsx";

interface T { id: number; code: string; kind: string; subject: string; status: string; priority: string; repair_status: string; created_at: string; updated_at: string; customer: string; phone: string | null; order: string | null; admin: string | null; technician: string | null }
interface Full extends T { email: string; bill_id: number | null; admin_id: number | null; technician_id: number | null; order_status: string | null; payment_status: string | null; total_paise: number | null; messages: Message[] }
const TONE: Record<string, string> = { open: "new", with_admin: "delayed", waiting: "in_progress", resolved: "completed", closed: "" };
/** "Waiting for you" is the customer's view of it. The team reads it the other way round. */
const say = (s: string) => (s === "waiting" ? "Waiting for customer" : TICKET_LABEL[s]!);

/** The list of tickets. Admins and technicians share it, but their servers allow different things. */
export function TicketDesk({ base = "/admin/support", api = "/admin/support", repairs }: { base?: string; api?: string; repairs?: boolean }) {
  const [sp, setSp] = useSearchParams(), status = sp.get("status") ?? "active", [q, setQ] = useState(""), search = useDebounced(q), [kind, setKind] = useState(""), [page, setPage] = useState(1);
  const r = useApi<{ items: T[]; page: number; pages: number; summary: Record<"open" | "with_admin" | "waiting" | "done" | "repairs", number> }>(`${api}${qs({ search, status: status === "all" ? "" : status, kind: repairs ? "repair" : kind, mine: repairs ? 1 : "", page })}`), s = r.data?.summary, pick = (v: string) => setSp(v === "active" ? {} : { status: v });
  useEffect(() => setPage(1), [search, status, kind]);
  return <>
    <Head title={repairs ? "My repairs" : "Support tickets"} />
    {s && !repairs && <Stats items={[{ label: "New", value: num(s.open), onClick: () => pick("open"), on: status === "open" }, { label: "With an admin", value: num(s.with_admin), onClick: () => pick("with_admin"), on: status === "with_admin" }, { label: "Waiting for customer", value: num(s.waiting), onClick: () => pick("waiting"), on: status === "waiting" }, { label: "Repairs open", value: num(s.repairs), onClick: () => setKind(kind === "repair" ? "" : "repair"), on: kind === "repair" }, { label: "Finished", value: num(s.done), onClick: () => pick("resolved"), on: status === "resolved" }]} />}
    <div className="filters"><input type="search" aria-label="Search tickets" placeholder="Ticket, customer, phone or order" value={q} onChange={(e) => setQ(e.target.value)} /><select aria-label="Status" value={status} onChange={(e) => pick(e.target.value)}><option value="active">Not finished</option>{TICKET_STATUS.map((v) => <option key={v} value={v}>{say(v)}</option>)}<option value="all">All</option></select>{!repairs && <select aria-label="About" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">About anything</option>{TICKET_KINDS.map((k) => <option key={k} value={k}>{TICKET_LABEL[k]}</option>)}</select>}</div>
    <State {...r} has={!!r.data} retry={r.reload}>{r.data?.items.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Ticket</th><th>Customer</th><th>About</th><th>Priority</th><th>Status</th><th>With</th><th>Last update</th></tr></thead><tbody>{r.data.items.map((t) => <tr key={t.id}><td><Link to={`${base}/${t.id}`}>{t.code}</Link><small>{stamp(t.created_at)}</small></td><td>{t.customer}<small>{t.phone}</small></td><td>{t.subject}<small>{[TICKET_LABEL[t.kind], t.order].filter(Boolean).join(", ")}</small></td><td><Status v={t.priority === "low" ? "" : t.priority}>{label(t.priority)}</Status></td><td><Status v={TONE[t.status]!}>{say(t.status)}</Status>{t.repair_status && <small>Repair: {label(t.repair_status).toLowerCase()}</small>}</td><td>{t.admin ?? "No admin yet"}{t.technician && <small>{t.technician}</small>}</td><td>{stamp(t.updated_at)}</td></tr>)}</tbody></table></div> : <Empty>{repairs ? "No repairs are assigned to you." : "No tickets here."}</Empty>}{r.data && <Pager {...r.data} onPage={setPage} />}</State>
  </>;
}

function AdminSide({ t, api, reload }: { t: Full; api: string; reload: () => Promise<void> }) {
  const toast = useToast(), team = useApi<{ id: number; name: string; role: string }[]>("/admin/team"), of = (role: string) => (team.data ?? []).filter((p) => p.role === role).map((p) => [String(p.id), p.name] as const);
  const save = (d: object, msg = "Ticket updated") => patch(`${api}/${t.id}`, d).then(async () => { toast(msg); await reload(); }).catch((e: Error) => toast(e.message));
  const undecided = t.kind === "repair" && ["requested", "declined"].includes(t.repair_status);
  return <section className="panel"><h2>Manage</h2><div className="fields one">
    <Select label="Status" value={t.status} onChange={(v) => void save({ status: v })} options={TICKET_STATUS.map((s) => [s, say(s)] as const)} />
    <Select label="Priority" value={t.priority} onChange={(v) => void save({ priority: v })} options={PRIORITIES.map((p) => [p, label(p)] as const)} />
    <Select label="Admin" value={String(t.admin_id ?? "")} onChange={(v) => void save({ admin_id: v ? Number(v) : null })} options={[["", "Nobody yet"], ...of("admin")]} />
    <Select label="Technician" value={String(t.technician_id ?? "")} onChange={(v) => void save({ technician_id: v ? Number(v) : null })} options={[["", "Nobody yet"], ...of("technician")]} hint={undecided ? "Choose one before you approve the repair" : undefined} />
  </div>{undecided && <div className="actions"><button className="btn btn-main" onClick={() => void save({ repair: "approved" }, "Repair approved")}>Approve repair</button>{t.repair_status === "requested" && <button className="btn" onClick={() => void save({ repair: "declined" }, "Repair declined")}>Decline</button>}</div>}</section>;
}

function AdminReply({ t, api, reload }: { t: Full; api: string; reload: () => Promise<void> }) {
  const [text, setText] = useState(""), [internal, setInternal] = useState(false), [resolve, setResolve] = useState(false), toast = useToast();
  return <Form action={internal ? "Save note" : "Send reply"} onSubmit={async () => { await post(`${api}/${t.id}/reply`, { message: text, internal, resolve: resolve && !internal }); setText(""); toast(internal ? "Note saved" : "Reply sent"); await reload(); }}>
    <Area label={internal ? "Note for the team" : `Reply to ${t.customer}`} value={text} onChange={setText} required maxLength={4000} rows={4} /><Check label="Staff only, the customer won't see it" checked={internal} onChange={setInternal} />{!internal && <Check label="This solves the ticket" checked={resolve} onChange={setResolve} />}
  </Form>;
}

/** A technician passes a ticket to an admin, leaves notes for the team, and moves their own approved repairs along. */
function TechSide({ t, reload }: { t: Full; reload: () => Promise<void> }) {
  const { me } = useSession(), admins = useApi<{ id: number; name: string }[]>("/tech/admins"), [to, setTo] = useState(""), [text, setText] = useState(""), [note, setNote] = useState(""), [why, setWhy] = useState(""), toast = useToast();
  const who = to || String(t.admin_id ?? admins.data?.[0]?.id ?? ""), done = ["resolved", "closed"].includes(t.status), steps: string[] = ["approved", ...REPAIR_STEPS], at = steps.indexOf(t.repair_status), mine = t.technician_id === me!.id, next = at >= 0 ? steps[at + 1] : undefined;
  return <>
    {t.kind === "repair" && mine && at >= 0 && !done && <section className="panel"><h2>Repair: {label(t.repair_status).toLowerCase()}</h2>{next ? <><Input label="Note for the team (optional)" value={why} onChange={setWhy} maxLength={1000} placeholder="Parts used, what was wrong" /><Act className="btn btn-main" run={async () => { await post(`/tech/tickets/${t.id}/repair`, { step: next, note: why }); setWhy(""); toast("Repair updated"); await reload(); }}>Mark as {label(next).toLowerCase()}</Act></> : <p className="note">This repair is finished.</p>}</section>}
    {!done && <section className="panel"><h2>Take it to an admin</h2><p className="note">Only an admin can answer the customer or change something because of a ticket.</p><Form action={t.status === "with_admin" ? "Remind the admin" : "Send to admin"} onSubmit={async () => { await post(`/tech/tickets/${t.id}/escalate`, { admin_id: Number(who), message: text }); setText(""); toast("The admin has it now"); await reload(); }}><Select label="Which admin?" value={who} onChange={setTo} options={(admins.data ?? []).map((a) => [String(a.id), a.name] as const)} /><Area label="What should they know?" value={text} onChange={setText} required maxLength={4000} /></Form></section>}
    <section className="panel"><h2>Add a staff note</h2><Form action="Save note" onSubmit={async () => { await post(`/tech/tickets/${t.id}/note`, { message: note }); setNote(""); toast("Note saved"); await reload(); }}><Area label="The customer won't see this" value={note} onChange={setNote} required maxLength={4000} /></Form></section>
  </>;
}

export function TicketPage({ base = "/admin/support", api = "/admin/support" }: { base?: string; api?: string }) {
  const { id } = useParams(), r = useApi<Full>(`${api}/${id}`), t = r.data, { can } = useSession(), admin = api.startsWith("/admin");
  return <State {...r} has={!!t} retry={r.reload}>{t && <>
    <nav className="crumbs"><Link to={base}>Support tickets</Link></nav>
    <Head title={t.subject} />
    <p className="meta"><span>{t.code}</span><Status v={TONE[t.status]!}>{say(t.status)}</Status><span>{TICKET_LABEL[t.kind]}</span><span>Opened {stamp(t.created_at)}</span></p>
    <div className="split ticket"><div className="group"><Thread messages={t.messages} staff />{admin && <section className="panel"><AdminReply t={t} api={api} reload={r.reload} /></section>}</div>
      <div className="group"><section className="panel"><h2>{t.customer}</h2><p>{t.phone && <><a href={`tel:${t.phone}`}>{t.phone}</a><br /></>}<a href={`mailto:${t.email}`}>{t.email}</a></p>{t.order && <p>Order {admin && can("bills") ? <Link to={`/admin/bills/${t.bill_id}`}>{t.order}</Link> : t.order}<small className="block">{label(t.order_status!)}, {label(t.payment_status!).toLowerCase()}, {inr(t.total_paise!)}</small></p>}</section>
        {admin ? <AdminSide t={t} api={api} reload={r.reload} /> : <TechSide t={t} reload={r.reload} />}</div></div>
  </>}</State>;
}

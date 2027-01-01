import { useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { label, TICKET_KINDS, TICKET_LABEL } from "../../shared/constants.ts";
import { post, useApi } from "../api.ts";
import { day, stamp } from "../format.ts";
import { useSession } from "../session.tsx";
import { Area, Confirm, Empty, Form, Input, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Loader } from "../ui/Mark.tsx";
import { Thread, type Message } from "../ui/Thread.tsx";

interface Row { id: number; code: string; kind: string; subject: string; status: string; repair_status: string; updated_at: string; order: string | null }
/** What a customer sees: whether we owe them an answer or they owe us one. */
const say = (s: string) => ({ open: "We're looking into it", with_admin: "We're looking into it", waiting: "We've replied" })[s] ?? TICKET_LABEL[s] ?? s;

export function TicketList() {
  const r = useApi<Row[]>("/account/tickets");
  return <State {...r} has={!!r.data} retry={r.reload}>{r.data?.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Ticket</th><th>About</th><th>Status</th><th>Last update</th></tr></thead><tbody>{r.data.map((t) => <tr key={t.id}><td><Link to={`/account/tickets/${t.id}`}>{t.code}</Link></td><td>{t.subject}<small>{[TICKET_LABEL[t.kind], t.order].filter(Boolean).join(", ")}</small></td><td><Status v={t.status === "waiting" ? "new" : t.status === "resolved" ? "completed" : t.status === "closed" ? "" : "in_progress"}>{say(t.status)}</Status>{t.repair_status && <small>Repair: {label(t.repair_status).toLowerCase()}</small>}</td><td>{stamp(t.updated_at)}</td></tr>)}</tbody></table></div> : <Empty action={<Link className="btn btn-main" to="/account/tickets/new">Open a ticket</Link>}>You have no support tickets.</Empty>}</State>;
}

function NewTicket() {
  const [sp] = useSearchParams(), go = useNavigate(), toast = useToast(), orders = useApi<{ id: number; number: string; bill_date: string; names: string | null }[]>("/account/orders"), kind0 = sp.get("kind") ?? "";
  const [f, setF] = useState({ kind: (TICKET_KINDS as readonly string[]).includes(kind0) ? kind0 : "order", order: sp.get("order") ?? "", subject: "", message: "" }), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  return <>
    <h1>Open a support ticket</h1><p className="lead">Tell us what happened. You'll see our answer here.</p>
    <Form action="Send ticket" onSubmit={async () => { const t = await post<{ id: number; code: string }>("/account/tickets", { kind: f.kind, subject: f.subject, message: f.message, order_id: f.order ? Number(f.order) : null }); toast(`Ticket ${t.code} sent`); void go(`/account/tickets/${t.id}`, { replace: true }); }}>
      <Select label="What's it about?" value={f.kind} onChange={set("kind")} options={TICKET_KINDS.map((k) => [k, TICKET_LABEL[k]!] as const)} />
      <Select label="Which order?" value={f.order} onChange={set("order")} options={[["", "Not about an order"], ...(orders.data ?? []).map((o) => [String(o.id), `${o.number}, ${day(o.bill_date)}`] as const)]} />
      <Input label="Subject" value={f.subject} onChange={set("subject")} required maxLength={140} wide placeholder={f.kind === "repair" ? "Motor stopped turning" : undefined} />
      <Area label="What happened?" value={f.message} onChange={set("message")} required rows={6} maxLength={4000} hint={f.kind === "repair" || f.kind === "return" ? "Name the part, what's wrong and when it started. Please don't send anything until we reply." : undefined} />
    </Form>
  </>;
}

function TicketView({ id }: { id: string }) {
  const r = useApi<Row & { bill_id: number | null; messages: Message[] }>(`/account/tickets/${id}`), t = r.data, [text, setText] = useState(""), [ask, setAsk] = useState(false), toast = useToast();
  return <State {...r} has={!!t} retry={r.reload}>{t && <>
    <h1>{t.subject}</h1>
    <p className="meta"><span>{t.code}</span><span>{TICKET_LABEL[t.kind]}</span>{t.bill_id && <Link to={`/account/orders/${t.bill_id}`}>{t.order}</Link>}<strong>{say(t.status)}</strong>{t.repair_status && <span>Repair: {label(t.repair_status).toLowerCase()}</span>}</p>
    <Thread messages={t.messages} />
    {t.status === "closed" ? <p>This ticket is closed. <Link to="/account/tickets/new">Open a new one</Link> if you need more help.</p> :
      <Form action="Send reply" extra={<button type="button" className="link" onClick={() => setAsk(true)}>Close this ticket</button>} onSubmit={async () => { await post(`/account/tickets/${t.id}/reply`, { message: text }); setText(""); toast("Reply sent"); await r.reload(); }}><Area label="Your reply" value={text} onChange={setText} required maxLength={4000} /></Form>}
    {ask && <Confirm title="Close this ticket?" text="Do this when the problem is solved. You can always open a new one." action="Close ticket" onClose={() => setAsk(false)} onYes={async () => { await post(`/account/tickets/${t.id}/close`); await r.reload(); }} />}
  </>}</State>;
}

export default function Tickets() {
  const { id } = useParams(), { me, ready } = useSession(), [sp] = useSearchParams();
  if (!ready) return <Loader full />;
  if (!me) return <Navigate to={`/login?next=/account/tickets${id ? `/${id}` : ""}`} replace />;
  return <div className="page">{id && <nav className="crumbs" aria-label="Breadcrumb"><Link to="/account/tickets">Support tickets</Link></nav>}
    {id === "new" ? <NewTicket key={sp.toString()} /> : id ? <TicketView id={id} /> : <><div className="band-head"><h1>Support tickets</h1><Link className="btn btn-main" to="/account/tickets/new">Open a ticket</Link></div><TicketList /></>}</div>;
}

import { useState } from "react";
import { useSearchParams } from "react-router";
import { label } from "../../shared/constants.ts";
import { post, useApi } from "../api.ts";
import { day, inr } from "../format.ts";
import { Act, Head } from "../admin/bits.tsx";
import { Check, Dialog, Empty, Form, Input, State, Status, useToast } from "../ui/kit.tsx";

interface O { id: number; number: string; bill_date: string; origin: string; status: string; customer_name: string; phone: string; address: string; city: string; state: string; pincode: string; payment_mode: string; payment_status: string; total_paise: number; courier: string; tracking: string; items: { name: string; sku: string; qty: number }[] | null }
const STAGES = [["confirmed", "To pack"], ["packed", "To send"], ["shipped", "Out for delivery"], ["delivered", "Delivered"]] as const;
const CASH = ["cod", "cash", ""];

function StepDialog({ o, onClose, onDone }: { o: O; onClose: () => void; onDone: () => Promise<void> }) {
  const ship = o.status === "packed", owes = o.payment_status === "unpaid", [courier, setCourier] = useState("Own delivery"), [tracking, setTracking] = useState(""), [cash, setCash] = useState(false), toast = useToast();
  return <Dialog title={ship ? `Send ${o.number}` : `${o.number} delivered?`} onClose={onClose}><Form action={ship ? "Mark as shipped" : "Mark as delivered"} onCancel={onClose} onSubmit={async () => {
    await post(`/tech/orders/${o.id}/step`, ship ? { to: "shipped", courier, tracking } : { to: "delivered", cash_collected: cash }); toast(ship ? "Marked as shipped" : "Marked as delivered"); onClose(); await onDone();
  }}>{ship ? <><Input label="Courier" value={courier} onChange={setCourier} required maxLength={80} /><Input label="Tracking number (optional)" value={tracking} onChange={setTracking} maxLength={80} hint="The customer sees this" /></> : owes ? <div className="wide"><Check label={`I collected ${inr(o.total_paise)} in cash or UPI`} checked={cash} onChange={setCash} /></div> : <p className="wide">It's already paid. Collect nothing.</p>}</Form></Dialog>;
}

export function Orders() {
  const [sp, setSp] = useSearchParams(), stage = sp.get("stage") ?? "confirmed", r = useApi<O[]>(`/tech/orders?stage=${stage}`), [open, setOpen] = useState<O | null>(null), toast = useToast();
  return <>
    <Head title="Pack and deliver" />
    <div className="tabs" role="tablist">{STAGES.map(([v, l]) => <button key={v} role="tab" aria-selected={stage === v} onClick={() => setSp(v === "confirmed" ? {} : { stage: v })}>{l}</button>)}</div>
    <State {...r} has={!!r.data} retry={r.reload}>{r.data?.length ? <ul className="jobs">{r.data.map((o) => {
      const owes = o.payment_status === "unpaid", cash = CASH.includes(o.payment_mode);
      return <li key={o.id} className="panel">
        <div className="panel-head"><h2>{o.number}</h2><span>{day(o.bill_date)}{o.origin === "counter" && ", counter bill"}</span></div>
        <ul className="pack">{o.items?.map((i, n) => <li key={n}><strong>{i.qty} ×</strong> {i.name}<small>{i.sku}</small></li>)}</ul>
        <address>{o.customer_name}<br />{[o.address, o.city, o.state, o.pincode].filter(Boolean).join(", ") || "No address on the bill"}{o.phone && <><br /><a href={`tel:${o.phone}`}>{o.phone}</a></>}</address>
        <p>{owes ? cash ? <Status v="warn">{o.status === "delivered" ? "Cash not recorded" : `Collect ${inr(o.total_paise)} on delivery`}</Status> : <Status v="bad">Not paid yet, by {label(o.payment_mode)}</Status> : <Status v="paid">{label(o.payment_status)}</Status>}{(o.courier || o.tracking) && <small>{[o.courier, o.tracking].filter(Boolean).join(", ")}</small>}</p>
        {o.status === "confirmed" && <Act className="btn btn-main" run={async () => { await post(`/tech/orders/${o.id}/step`, { to: "packed" }); toast(`${o.number} packed`); await r.reload(); }}>Mark as packed</Act>}
        {o.status === "packed" && (owes && !cash ? <p className="note">An admin has to check the payment before this leaves.</p> : <button className="btn btn-main" onClick={() => setOpen(o)}>Send it</button>)}
        {o.status === "shipped" && <button className="btn btn-main" onClick={() => setOpen(o)}>It's delivered</button>}
      </li>; })}</ul> : <Empty>{{ confirmed: "Nothing to pack. Orders appear here once an admin confirms them.", packed: "Nothing is waiting to be sent.", shipped: "Nothing is out for delivery.", delivered: "No deliveries yet." }[stage]}</Empty>}</State>
    {open && <StepDialog o={open} onClose={() => setOpen(null)} onDone={r.reload} />}
  </>;
}

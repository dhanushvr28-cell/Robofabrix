import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { INVOICE_STATUS, label, PAYMENT_MODES } from "../../shared/constants.ts";
import { del, patch, post, useApi } from "../api.ts";
import { useSession } from "../session.tsx";
import { inr } from "../format.ts";
import { BillPaper, Timeline, type BillDoc } from "../ui/BillPaper.tsx";
import { Check, Confirm, Dialog, Form, Input, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Act, Head } from "./bits.tsx";

const ASK: Record<string, [string, string]> = { cancelled: ["Cancel this bill?", "The parts go back into stock. This can't be undone."], refunded: ["Refund this bill?", "The parts go back into stock and the bill leaves your sales. This can't be undone."] };

function Update({ b, onDone }: { b: BillDoc; onDone: () => Promise<void> }) {
  const { me } = useSession(), toast = useToast(), [st, setSt] = useState(b.status), [pay, setPay] = useState(b.payment_status), [mode, setMode] = useState(b.payment_mode), [courier, setCourier] = useState(b.courier), [tracking, setTracking] = useState(b.tracking), [ask, setAsk] = useState(""), [hand, setHand] = useState(false), late = b.status === "cancelled", online = !!b.razorpay_payment_id;
  const save = async (status: string) => { await patch(`/admin/bills/${b.id}`, { status, ...(ASK[status] ? (status === "refunded" && online ? { refunded_by_hand: hand } : {}) : { payment_status: pay, payment_mode: mode, courier, tracking }) }); toast("Bill updated"); await onDone(); };
  const choices = late ? (["cancelled", "refunded"] as const) : INVOICE_STATUS.filter((s) => (s === "refunded" ? me?.role === "admin" && b.payment_status === "paid" : s === "cancelled" ? b.payment_status === "unpaid" : true));
  return (
    <section className="panel no-print">{late && <p><strong>This order was paid after it was cancelled.</strong> Refund it to return {inr(b.total_paise)}.</p>}
    <Form action="Save changes" onSubmit={async () => { if (late && st === "cancelled") throw new Error("Choose “Refunded” to return the money."); if (ASK[st]) setAsk(st); else await save(st); }}>
      <Select label="Order status" value={st} onChange={setSt} options={choices.map((s) => [s, label(s)] as const)} />
      {!late && <><Select label="Payment" value={pay} onChange={setPay} options={[["unpaid", "Unpaid"], ["paid", "Paid"]]} /><Select label="Payment method" value={mode} onChange={setMode} options={[["", "Not decided"], ...PAYMENT_MODES.map((m) => [m, label(m)] as const)]} /><Input label="Courier" value={courier} onChange={setCourier} maxLength={80} /><Input label="Tracking number" value={tracking} onChange={setTracking} maxLength={80} hint="The customer sees this" /></>}
    </Form>{ask && <Dialog title={ASK[ask]![0]} onClose={() => setAsk("")}><p className="lead">{ASK[ask]![1]} {ask === "refunded" && (online ? hand ? "Nothing is sent through Razorpay." : `Razorpay sends ${inr(b.total_paise)} back to the customer.` : "Return the money to the customer yourself.")}</p><Form danger action={ask === "cancelled" ? "Cancel bill" : "Refund bill"} onCancel={() => setAsk("")} onSubmit={async () => { await save(ask); setAsk(""); }}>{ask === "refunded" && online && <div className="wide"><Check label="I've already returned the money another way" checked={hand} onChange={setHand} /></div>}</Form></Dialog>}</section>
  );
}

/** A UPI or bank payment the customer says they made. Only a person who can see the bank account can confirm it. */
function Claim({ b, onDone }: { b: BillDoc; onDone: () => Promise<void> }) {
  const toast = useToast(), set = async (d: object, msg: string) => { await patch(`/admin/bills/${b.id}`, d); toast(msg); await onDone(); };
  return <section className="panel claim no-print"><h2>Check this payment</h2><p>The customer says they sent <strong>{inr(b.total_paise)}</strong> by {label(b.payment_mode)}, reference <strong>{b.payment_ref}</strong>. Look for it in your bank or UPI app.</p>{b.same_ref && <p className="bad">The same reference was given for {b.same_ref}. One payment can't cover two bills.</p>}<div className="actions"><Act className="btn btn-main" run={() => set({ payment_status: "paid", ...(b.status === "placed" ? { status: "confirmed" } : {}) }, "Marked as paid")}>{b.status === "placed" ? "Money received, confirm order" : "Money received"}</Act><Act run={() => set({ reject_reference: true }, "The customer is asked to check the reference")}>Can't find it</Act></div></section>;
}

export default function BillView() {
  const { id } = useParams(), r = useApi<BillDoc>(`/admin/bills/${id}`), { me } = useSession(), toast = useToast(), go = useNavigate(), [gone, setGone] = useState(false), b = r.data, closed = b && ["cancelled", "refunded"].includes(b.status);
  return (
    <State {...r} has={!!b} retry={r.reload}>{b && <>
      <Head title={b.number}>
        {b.kind === "quotation" && <Act className="btn btn-main" run={async () => { const x = await post<{ number: string }>(`/admin/bills/${b.id}/invoice`); toast(`Invoice ${x.number} created`); await r.reload(); }}>Turn into an invoice</Act>}
        <button className="btn" onClick={() => window.print()}>Print or save as PDF</button>
        {b.kind === "quotation" && me?.role === "admin" && <button className="btn" onClick={() => setGone(true)}>Delete</button>}
      </Head>
      <p className="no-print meta"><Status v={b.status}>{label(b.status)}</Status>{b.origin === "online" && <span>Placed on the website</span>}{b.enquiry && <span>From enquiry {b.enquiry}</span>}{b.remarks && <span>{b.remarks}</span>}{b.refund_id && <span>Refund {b.refund_id}</span>}</p>
      {b.kind === "invoice" && !closed && b.payment_ref && b.payment_status === "unpaid" && <Claim b={b} onDone={r.reload} />}
      {b.kind === "invoice" && (!closed || (b.status === "cancelled" && b.payment_status === "paid" && me?.role === "admin")) && <Update key={b.status + b.payment_status + b.payment_mode + b.courier + b.tracking} b={b} onDone={r.reload} />}
      <BillPaper b={b} />
      <section className="panel no-print"><h2>History</h2><Timeline events={b.events} /></section>
      {gone && <Confirm title={`Delete ${b.number}?`} text="This can't be undone." action="Delete quotation" onClose={() => setGone(false)} onYes={async () => { await del(`/admin/bills/${b.id}`); toast("Quotation deleted"); void go("/admin/bills"); }} />}
    </>}</State>
  );
}

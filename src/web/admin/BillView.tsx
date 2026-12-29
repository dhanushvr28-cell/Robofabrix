import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { INVOICE_STATUS, label, PAYMENT_MODES } from "../../shared/constants.ts";
import { del, patch, post, useApi } from "../api.ts";
import { useSession } from "../session.tsx";
import { BillPaper, type BillDoc } from "../ui/BillPaper.tsx";
import { Confirm, Form, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Act, Head } from "./bits.tsx";

const ASK: Record<string, [string, string]> = { cancelled: ["Cancel this bill?", "The parts go back into stock. This can't be undone."], refunded: ["Refund this bill?", "The parts go back into stock and the bill leaves your sales. Return the money to the customer separately. This can't be undone."] };

function Update({ b, onDone }: { b: BillDoc; onDone: () => Promise<void> }) {
  const { me } = useSession(), toast = useToast(), [st, setSt] = useState(b.status), [pay, setPay] = useState(b.payment_status), [mode, setMode] = useState(b.payment_mode), [ask, setAsk] = useState("");
  const save = async (status: string) => { await patch(`/admin/bills/${b.id}`, { status, ...(ASK[status] ? {} : { payment_status: pay, payment_mode: mode }) }); toast("Bill updated"); await onDone(); };
  const choices = INVOICE_STATUS.filter((s) => (s === "refunded" ? me?.role === "admin" && b.payment_status === "paid" : s === "cancelled" ? b.payment_status === "unpaid" : true));
  return (
    <section className="panel no-print"><Form action="Save changes" onSubmit={async () => { if (ASK[st]) setAsk(st); else await save(st); }}>
      <Select label="Order status" value={st} onChange={setSt} options={choices.map((s) => [s, label(s)] as const)} /><Select label="Payment" value={pay} onChange={setPay} options={[["unpaid", "Unpaid"], ["paid", "Paid"]]} /><Select label="Payment method" value={mode} onChange={setMode} options={[["", "Not decided"], ...PAYMENT_MODES.map((m) => [m, label(m)] as const)]} />
    </Form>{ask && <Confirm title={ASK[ask]![0]} text={ASK[ask]![1]} action={ask === "cancelled" ? "Cancel bill" : "Refund bill"} onClose={() => setAsk("")} onYes={() => save(ask)} />}</section>
  );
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
      <p className="no-print meta"><Status v={b.status}>{label(b.status)}</Status>{b.origin === "online" && <span>Placed on the website</span>}{b.enquiry && <span>From enquiry {b.enquiry}</span>}{b.remarks && <span>{b.remarks}</span>}</p>
      {b.kind === "invoice" && !closed && <Update key={b.status + b.payment_status} b={b} onDone={r.reload} />}
      <BillPaper b={b} />
      {gone && <Confirm title={`Delete ${b.number}?`} text="This can't be undone." action="Delete quotation" onClose={() => setGone(false)} onYes={async () => { await del(`/admin/bills/${b.id}`); toast("Quotation deleted"); void go("/admin/bills"); }} />}
    </>}</State>
  );
}

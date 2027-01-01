import { Banknote, CreditCard, Landmark, Smartphone } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { post } from "../api.ts";
import { inr } from "../format.ts";
import { useSession, type Config } from "../session.tsx";
import { CopyButton } from "../ui/Copy.tsx";
import { Form, Input, useToast } from "../ui/kit.tsx";
import type { BillDoc } from "../ui/BillPaper.tsx";
import { Qr } from "../ui/Qr.tsx";
import { PAY_NOTE, payOnline } from "./pay.ts";

export const ModeIcon = ({ mode }: { mode: string }) => { const I = { cod: Banknote, razorpay: CreditCard, upi: Smartphone }[mode] ?? Landmark; return <I size={22} aria-hidden="true" />; };

/** The ways to pay that are open for an order of this size. */
export function waysToPay(config: Config, total: number): [mode: string, label: string, hint: string][] {
  const codOk = config.cod_limit_paise === 0 || total <= config.cod_limit_paise;
  return ([
    config.upi_on && ["upi", "UPI", "Scan a QR code or open GPay, PhonePe, Paytm or any UPI app."],
    config.card_payments && ["razorpay", "Card, net banking or wallet", "Pay now on Razorpay's secure page. Confirmed at once."],
    config.bank_on && ["bank_transfer", "Bank transfer", "Send by NEFT, IMPS or RTGS from your bank."],
    config.cod_on && codOk && ["cod", "Cash on delivery", "Pay when the parcel arrives."],
  ] as const).filter((m) => !!m) as [string, string, string][];
}

const Row = ({ k, v }: { k: string; v: string }) => <div><dt>{k}</dt><dd>{v}<CopyButton text={v} what={k.toLowerCase()} /></dd></div>;

/** Says where the money stands, and lets the customer pay, for each way of paying. */
export function PayPanel({ b, email, reload }: { b: BillDoc; email: string; reload: () => Promise<void> }) {
  const { config } = useSession(), toast = useToast(), [ref, setRef] = useState(""), [again, setAgain] = useState(false), [busy, setBusy] = useState(false);
  if (b.payment_status === "refunded") return <p className="paynote no-print"><strong>Refunded.</strong> {inr(b.total_paise)} was sent back to you. Banks can take a few days to show it.</p>;
  if (b.payment_status === "paid") return b.status === "cancelled" ? <p className="paynote no-print"><strong>We owe you a refund.</strong> Your payment arrived after the order was cancelled. We'll return {inr(b.total_paise)}.</p> : <p className="paynote is-paid no-print"><strong>Paid.</strong> We've received {inr(b.total_paise)}.</p>;
  if (["cancelled", "refunded"].includes(b.status) || b.kind !== "invoice") return null;
  const other = b.status === "placed" && !b.payment_ref ? waysToPay(config, b.total_paise).filter(([m]) => m !== b.payment_mode) : [], amount = (b.total_paise / 100).toFixed(2), to = b.pay_to;
  const change = async (m: string) => { setBusy(true); try { await post(`/account/orders/${b.id}/mode`, { payment_mode: m }); await reload(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } };
  const link = to?.upi_id ? `upi://pay?pa=${encodeURIComponent(to.upi_id)}&pn=${encodeURIComponent(to.upi_name ?? "")}&am=${amount}&cu=INR&tn=${encodeURIComponent(b.number)}` : "";
  const online = () => payOnline(b.id, { name: b.customer_name, email, phone: b.phone }, (o) => { toast(PAY_NOTE[o]); if (o === "paid") void reload(); if (o === "checking") setTimeout(() => void reload(), 4000); }).catch((e: Error) => toast(e.message));
  return (
    <section className="payto no-print" aria-label="Payment">
      {b.payment_ref && !again ? <>
        <h2>We're checking your payment</h2><p>You told us you sent {inr(b.total_paise)} with the reference <strong>{b.payment_ref}</strong>. This page shows “Paid” as soon as we've found it.</p><button type="button" className="link" onClick={() => setAgain(true)}>Correct the reference number</button>
      </> : b.payment_mode === "cod" ? <><h2>Pay on delivery</h2><p>Keep {inr(b.total_paise)} ready for when the parcel arrives.</p></>
        : b.payment_mode === "razorpay" ? <><h2>Pay {inr(b.total_paise)}</h2><p>Your order is saved. If you've just paid, reload this page in a minute and don't pay twice.</p><button type="button" className="btn btn-main btn-big" onClick={() => void online()}>Pay now</button></>
        : to ? <>
          <h2>{again ? "Correct the reference number" : `Pay ${inr(b.total_paise)}`}</h2>
          {!again && <div className="payto-how">
            {link && <><Qr text={link} label={`UPI QR code to pay ${inr(b.total_paise)} for ${b.number}`} /><div><p>Scan this with any UPI app. The amount and order number are already filled in.</p><dl className="copyrows"><Row k="UPI ID" v={to.upi_id!} /><Row k="Amount" v={amount} /><Row k="Note" v={b.number} /></dl><a className="btn btn-main only-touch" href={link}>Open my UPI app</a></div></>}
            {to.bank_account && <div><p>Send the exact amount, with the order number as the remark.</p><dl className="copyrows"><Row k="Account name" v={to.bank_holder || config.company_name} /><Row k="Account number" v={to.bank_account} /><Row k="IFSC" v={to.bank_ifsc ?? ""} />{to.bank_name && <Row k="Bank" v={to.bank_name} />}<Row k="Amount" v={amount} /><Row k="Remark" v={b.number} /></dl></div>}
          </div>}
          <Form action="I've paid" onCancel={again ? () => setAgain(false) : undefined} onSubmit={async () => { await post(`/account/orders/${b.id}/reference`, { reference: ref }); setAgain(false); toast("Thank you. We'll check it and update this page."); await reload(); }}><Input label="UTR or reference number" value={ref} onChange={setRef} required minLength={6} maxLength={40} hint="Your UPI app or bank shows it after you pay" wide /></Form>
        </> : !["upi", "bank_transfer"].includes(b.payment_mode) ? <><h2>Not paid yet</h2><p>{inr(b.total_paise)} is due for this order.</p></> : <><h2>Not paid yet</h2><p>We'll send payment details for {inr(b.total_paise)} to {b.phone || b.email} once we confirm the order. Put {b.number} in the payment note.</p></>}
      {other.length > 0 && <p className="other-ways">Pay another way: {other.map(([m, l]) => <button key={m} type="button" className="link" disabled={busy} onClick={() => void change(m)}>{l}</button>)}</p>}
      <p className="fine">A problem with paying? <Link to={`/account/tickets/new?kind=payment&order=${b.id}`}>Open a support ticket</Link>.</p>
    </section>
  );
}

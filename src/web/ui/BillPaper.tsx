import { label, STATES } from "../../shared/constants.ts";
import { day, inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { Mark } from "./Mark.tsx";

export interface BillEvent { what: string; note: string; created_at: string; by?: string | null }
export interface BillDoc {
  id: number; number: string; kind: string; bill_date: string; status: string; payment_status: string; payment_mode: string; payment_ref: string; customer_name: string; customer_type: string; gstin: string; seller_gstin: string; phone: string; email: string;
  address: string; city: string; state: string; pincode: string; tax_paise: number; total_paise: number; remarks?: string; enquiry?: string | null; origin?: string; courier: string; tracking: string; same_ref?: string | null; razorpay_payment_id?: string | null; refund_id?: string; user_id?: number | null;
  items: { id?: number; name: string; sku: string; hsn: string; qty: number; unit_price_paise: number; gst_rate: number; total_paise: number; tax_paise: number; product_id?: number | null; slug?: string | null; reviewed?: boolean }[];
  events: BillEvent[]; pay_to?: PayTo | null;
}
export interface PayTo { upi_id?: string; upi_name?: string; bank_holder?: string; bank_name?: string; bank_account?: string; bank_ifsc?: string }

/** The printable bill. Prints black on white. GST shows only on bills made while the shop had a GSTIN. */
export function BillPaper({ b }: { b: BillDoc }) {
  const { config } = useSession(), gst = !!b.seller_gstin;
  // Inside one state GST is half central and half state. Between states it's integrated GST.
  const inside = !STATES[b.state] || STATES[b.state] === b.seller_gstin.slice(0, 2), half = Math.floor(b.tax_paise / 2);
  return (
    <article className="paper">
      <header>
        <div className="brand"><Mark size={34} /><span>{config.company_name}</span></div>
        <div><h2>{b.kind === "quotation" ? "Quotation" : gst ? "Tax invoice" : "Invoice"} {b.number}</h2><p>{day(b.bill_date)}</p></div>
      </header>
      <div className="paper-who">
        <p><strong>From</strong><br />{config.company_name}<br />{config.address && <>{config.address}<br /></>}{config.phone && <>{config.phone}<br /></>}{config.email}{gst && <><br />GSTIN {b.seller_gstin}</>}</p>
        <p><strong>To</strong><br />{b.customer_name}<br />{b.address && <>{b.address}<br /></>}{[b.city, b.state, b.pincode].filter(Boolean).join(", ")}{b.phone && <><br />{b.phone}</>}{b.gstin && <><br />GSTIN {b.gstin}</>}{gst && b.state && <><br />Place of supply: {b.state}{STATES[b.state] && ` (${STATES[b.state]})`}</>}</p>
      </div>
      <div className="table-wrap"><table className="table"><thead><tr><th>Item</th>{gst && <th>HSN</th>}<th className="n">Qty</th><th className="n">Rate</th>{gst && <th className="n">GST</th>}<th className="n">Amount</th></tr></thead>
        <tbody>{b.items.map((i, k) => <tr key={k}><td>{i.name}{i.sku && <small>{i.sku}</small>}</td>{gst && <td>{i.hsn}</td>}<td className="n">{i.qty}</td><td className="n">{inr(i.unit_price_paise)}</td>{gst && <td className="n">{i.gst_rate}%</td>}<td className="n">{inr(i.total_paise)}</td></tr>)}</tbody></table></div>
      <dl className="paper-total">{gst && <><div><dt>Before GST</dt><dd>{inr(b.total_paise - b.tax_paise)}</dd></div>{inside ? <><div><dt>CGST</dt><dd>{inr(half)}</dd></div><div><dt>SGST</dt><dd>{inr(b.tax_paise - half)}</dd></div></> : <div><dt>IGST</dt><dd>{inr(b.tax_paise)}</dd></div>}</>}<div className="grand"><dt>Total</dt><dd>{inr(b.total_paise)}</dd></div></dl>
      {b.kind === "invoice" && <p>Payment: {label(b.payment_status)}{b.payment_mode && `, ${label(b.payment_mode)}`}{b.payment_status === "paid" && b.payment_ref && `, reference ${b.payment_ref}`}</p>}
      {!gst && <p className="fine">No GST is charged on this bill.</p>}
    </article>
  );
}

const SAY: Record<string, string> = { placed: "Order placed", confirmed: "Confirmed", packed: "Packed", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled", refunded: "Refunded", paid: "Payment received", unpaid: "Marked as not paid", "payment sent": "Payment sent by customer", "payment not found": "Payment not found", "payment method": "Payment method changed", tracking: "Tracking updated", quotation: "Quotation made" };
export const Timeline = ({ events }: { events: BillEvent[] }) => <ol className="timeline">{[...events].reverse().map((e, i) => <li key={i}><strong>{SAY[e.what] ?? label(e.what)}</strong><time>{new Date(e.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</time>{(e.note || e.by) && <span>{[e.note, e.by].filter(Boolean).join(", by ")}</span>}</li>)}</ol>;

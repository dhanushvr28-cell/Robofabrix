import { label } from "../../shared/constants.ts";
import { day, inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { Mark } from "./Mark.tsx";

export interface BillDoc {
  id: number; number: string; kind: string; bill_date: string; status: string; payment_status: string; payment_mode: string; customer_name: string; customer_type: string; gstin: string; phone: string; email: string;
  address: string; city: string; state: string; pincode: string; tax_paise: number; total_paise: number; remarks?: string; enquiry?: string | null; origin?: string;
  items: { id?: number; name: string; sku: string; hsn: string; qty: number; unit_price_paise: number; gst_rate: number; total_paise: number; tax_paise: number }[];
}

/** The printable bill. Prints black on white. */
export function BillPaper({ b }: { b: BillDoc }) {
  const { config } = useSession();
  return (
    <article className="paper">
      <header>
        <div className="brand"><Mark size={34} /><span>{config.company_name}</span></div>
        <div><h2>{b.kind === "quotation" ? "Quotation" : config.gstin ? "Tax invoice" : "Invoice"} {b.number}</h2><p>{day(b.bill_date)}</p></div>
      </header>
      <div className="paper-who">
        <p><strong>From</strong><br />{config.address && <>{config.address}<br /></>}{config.phone && <>{config.phone}<br /></>}{config.email}{config.gstin && <><br />GSTIN {config.gstin}</>}</p>
        <p><strong>To</strong><br />{b.customer_name}<br />{b.address && <>{b.address}<br /></>}{[b.city, b.state, b.pincode].filter(Boolean).join(", ")}{b.phone && <><br />{b.phone}</>}{b.gstin && <><br />GSTIN {b.gstin}</>}</p>
      </div>
      <div className="table-wrap"><table className="table"><thead><tr><th>Item</th><th>HSN</th><th className="n">Qty</th><th className="n">Rate</th><th className="n">GST</th><th className="n">Amount</th></tr></thead>
        <tbody>{b.items.map((i, k) => <tr key={k}><td>{i.name}{i.sku && <small>{i.sku}</small>}</td><td>{i.hsn}</td><td className="n">{i.qty}</td><td className="n">{inr(i.unit_price_paise)}</td><td className="n">{i.gst_rate}%</td><td className="n">{inr(i.total_paise)}</td></tr>)}</tbody></table></div>
      <dl className="paper-total"><div><dt>Before GST</dt><dd>{inr(b.total_paise - b.tax_paise)}</dd></div><div><dt>GST</dt><dd>{inr(b.tax_paise)}</dd></div><div className="grand"><dt>Total</dt><dd>{inr(b.total_paise)}</dd></div></dl>
      {b.kind === "invoice" && <p>Payment: {label(b.payment_status)}{b.payment_mode && `, ${label(b.payment_mode)}`}</p>}
    </article>
  );
}

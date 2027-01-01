import { FileText, Mail, MessageCircle, PackageSearch, Phone } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { CopyButton } from "../ui/Copy.tsx";
import { waysToPay } from "./PayPanel.tsx";

export default function Support() {
  const { me, config } = useSession(), ship = config.delivery_paise > 0;
  const topics: [string, [string, ReactNode][]][] = [
    ["Paying", [
      ["How can I pay?", <ul key="p">{waysToPay(config, 0).map(([m, l, h]) => <li key={m}><strong>{l}:</strong> {h}</li>)}</ul>],
      ["I paid by UPI or bank transfer. What now?", <p key="u">Open the order from <Link to="/account">your orders</Link> and enter the UTR or reference number that your app shows. We find the payment and the page changes to “Paid”.</p>],
      ...(config.card_payments ? [["My online payment didn't go through. What now?", <p key="f">Your order is saved. Open it from <Link to="/account">your orders</Link> and press “Pay now”. If money left your account and the order still says unpaid after a few minutes, <Link to="/account/tickets/new?kind=payment">send us</Link> the order number and the payment id. Don't pay twice.</p>] as [string, ReactNode]] : []),
      ["Is GST included?", <p key="g">{config.gstin ? "Yes. Every price in the shop includes GST. For a business invoice, enter your GSTIN at checkout." : "We don't charge GST, because we aren't registered for it. The price you see is the price you pay, plus any delivery."}</p>],
      ["Where's my invoice?", <p key="i">Open the order from <Link to="/account">your orders</Link> and choose “Print or save as PDF”.</p>],
    ]],
    ["Orders and delivery", [
      ["Where's my order?", <p key="w">Open it from <Link to="/account">your orders</Link>. It shows whether the order is placed, confirmed, packed, shipped or delivered.</p>],
      ["What does delivery cost?", <p key="c">{ship ? <>Delivery is {inr(config.delivery_paise)}{config.free_delivery_over_paise > 0 && <>, and free on orders of {inr(config.free_delivery_over_paise)} or more</>}.</> : "Any delivery charge is shown at checkout, before you place the order."}{config.info.deliveredWithin && ` Parcels usually arrive in ${config.info.deliveredWithin}.`}</p>],
      ["Can I cancel?", <p key="x">Yes. While the order says “Placed” and isn't paid, press “Cancel order” on its page. After that, <Link to="/account/tickets/new?kind=order">open a ticket</Link>.</p>],
      ["A part is wrong, damaged or missing", <p key="d">Keep the packaging, take a photo and use “Get help with this order” on the order page. We'll reply with the next step. The <Link to="/policies/returns">returns policy</Link> has more.</p>],
      ["Can you repair a part?", <p key="re">{config.info.repairNote || <>Ask us first. <Link to="/account/tickets/new?kind=repair">Open a repair request</Link>, and follow each step of the repair on your ticket once it's approved.</>}</p>],
    ]],
    ["Choosing parts", [
      ["How do I know a part will fit?", <p key="t">Each part's page lists its measurements and has a 3D model or photo. If you're not sure, <Link to="/contact">tell us what you're building</Link> before you order.</p>],
      ["Can I get a quotation for a lab or class?", <p key="q">Yes. Add the parts to your cart and press “Get quote”. The list is filled in for you.</p>],
    ]],
    ["Your account", [
      ["Do I need an account?", <p key="a">Only to place an order. You can browse, fill a cart and ask for a quote without one.</p>],
      ["I forgot my password", config.password_reset ? <p key="r"><Link to="/forgot">Get a code by email</Link> and choose a new one. The code works for 10 minutes.</p> : <p key="r">Email <a href={`mailto:${config.email}`}>{config.email}</a> from the address on your account and we'll help you sign in.</p>],
    ]],
  ];
  return (
    <div className="wide-page">
      <header><h1>How can we help?</h1></header>
      <ul className="help">
        <li><Link to="/account"><PackageSearch size={26} aria-hidden="true" /><strong>Track or cancel an order</strong><span>{me ? "Open your orders" : "Sign in to see your orders"}</span></Link></li>
        <li><Link to="/contact?quote=cart"><FileText size={26} aria-hidden="true" /><strong>Get a quote</strong><span>For a lab, class or company</span></Link></li>
        <li><Link to="/account/tickets"><MessageCircle size={26} aria-hidden="true" /><strong>Open a support ticket</strong><span>For orders, payments, returns and repairs</span></Link></li>
      </ul>
      <div className="support">
        <aside aria-label="Contact details">
          <h2>Talk to us</h2>
          <p className="reach"><Mail size={19} aria-hidden="true" /><a href={`mailto:${config.email}`}>{config.email}</a><CopyButton text={config.email} /></p>
          {config.phone && <p className="reach"><Phone size={19} aria-hidden="true" /><a href={`tel:${config.phone}`}>{config.phone}</a><CopyButton text={config.phone} /></p>}
          {config.info.whatsapp && <p className="reach"><MessageCircle size={19} aria-hidden="true" /><a href={`https://wa.me/${config.info.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp</a></p>}
          {config.info.supportHours && <p>{config.info.supportHours}</p>}
          <p className="fine">Have your order number ready. It starts with RFI.</p>
        </aside>
        <div>{topics.map(([h, list]) => <section key={h}><h2>{h}</h2>{list.map(([q, a]) => <details key={q} className="ask"><summary>{q}</summary><div>{a}</div></details>)}</section>)}</div>
      </div>
    </div>
  );
}

import type { ReactNode } from "react";
import { Link, Navigate, NavLink, useParams } from "react-router";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { Slide, TabMark, useDirection } from "../ui/motion.tsx";

/** These pages say only what the shop really does. Have them checked before you rely on them, and update them if the shop changes. */
export default function Policies() {
  const { topic = "" } = useParams(), { config } = useSession(), ask = <Link to="/contact">contact us</Link>, mail = <a href={`mailto:${config.email}`}>{config.email}</a>;
  const C = config.info, pages: Record<string, [string, ReactNode]> = {
    delivery: ["Delivery", <>
      <h2>What it costs</h2><p>{config.delivery_paise > 0 ? <>Delivery is {inr(config.delivery_paise)}{config.free_delivery_over_paise > 0 && <>, and free on orders of {inr(config.free_delivery_over_paise)} or more</>}.</> : "Any delivery charge is shown at checkout."} You see the full total before you place an order.</p>
      <h2>Where we deliver</h2><p>{config.ship_to === "state" ? `We deliver within ${config.state} for now.` : "We deliver across India."}</p>
      <h2>When it arrives</h2><p>{C.dispatchWithin && `We send orders within ${C.dispatchWithin}. `}{C.deliveredWithin && `Parcels usually arrive in ${C.deliveredWithin}. `}Your order page shows when it has been packed and shipped. If you have a deadline, {ask} before you order.</p>
      <h2>If it doesn't arrive</h2><p>Open the order and choose “Get help with this order”, or write to {mail} with the order number.</p></>],
    returns: ["Cancelling and returns", <>
      <h2>Cancelling</h2><p>You can cancel an order yourself while it says “Placed” and hasn't been paid. Open it from <Link to="/account">your orders</Link> and press “Cancel order”. If it's already paid or confirmed, {ask} as soon as you can.</p>
      <h2>Wrong, damaged or missing parts</h2><p>Tell us {C.returnWithin ? `within ${C.returnWithin} of delivery` : "as soon as you notice"}. Include the order number, the part and a photo. Please wait for our reply before you send anything back.</p>
      <h2>Repairs</h2><p>{C.repairNote || <>Open a <Link to="/account/tickets/new?kind=repair">repair request</Link> and tell us what's wrong. Please don't send a part until we've approved the repair.</>}</p>
      <h2>Refunds</h2><p>When we agree a refund, {C.refundWithin ? `we send it within ${C.refundWithin}` : "we tell you how and when it will be sent"}. Your order page then shows “Refunded”.</p>
      <p>Nothing here takes away rights you have under Indian consumer law.</p></>],
    privacy: ["Privacy", <>
      <h2>What we keep</h2><ul><li><strong>Your account:</strong> name, email, phone and address, if you give them. Your password is stored scrambled, so nobody here can read it.</li><li><strong>Your orders, tickets and enquiries:</strong> what you ordered or asked, so we can deliver it, answer you and issue invoices.</li><li><strong>Your payment reference:</strong> if you pay by UPI or bank transfer, the reference number you give us, so we can find the payment.</li><li><strong>Your reviews:</strong> shown in the shop with your first name.</li></ul>
      <h2>What we don't keep</h2><p>We never see or store your card number or UPI PIN.</p>
      <h2>Who else handles it</h2><p>We use other companies to run the website and its database{config.card_payments && ", Razorpay for online payments"}{config.password_reset && ", Google or another email service to send codes and order updates"}, and couriers who need your name, address and phone number to deliver.</p>
      <h2>Cookies</h2><p>One cookie keeps you signed in. Your browser also remembers your cart and whether you chose the light or dark theme. We don't use advertising or tracking cookies.</p>
      <h2>Your choices</h2><p>You can change your details in <Link to="/account">your account</Link>. To get a copy of them or ask us to delete them, write to {mail}. We may have to keep invoices for tax records.</p></>],
    terms: ["Terms", <>
      <h2>Prices</h2><p>Prices are in rupees{config.gstin ? " and include GST" : ". We aren't registered for GST, so none is charged"}. The price when you place the order is the price you pay.</p>
      <h2>Orders</h2><p>An order holds the parts for you. If we can't supply something, we'll contact you, and you won't pay for a part you don't receive.</p>
      <h2>Quotations</h2><p>A quotation isn't an order. Parts are held once you accept it and we issue an invoice.</p>
      <h2>Using the parts</h2><p>Our parts are for building robots and models. Check the voltage and load on the part's page, and supervise children while they build. Don't use the parts where a failure could hurt someone.</p>
      <h2>Your account</h2><p>Keep your password to yourself and give us an address and phone number that work.</p>
      <h2>Which law applies</h2><p>Indian law applies to these terms.</p></>],
  };
  const page = pages[topic], dir = useDirection(Object.keys(pages).indexOf(topic));
  if (!page) return <Navigate to="/policies/delivery" replace />;
  return (
    <div className="shop">
      <aside aria-label="Policies">{Object.entries(pages).map(([k, [t]]) => <NavLink key={k} to={`/policies/${k}`} className={({ isActive }) => (isActive ? "on" : "")}>{({ isActive }) => <>{isActive && <TabMark id="policy" />}<span>{t}</span></>}</NavLink>)}</aside>
      <article><Slide id={topic} dir={dir} className="prose"><h1>{page[0]}</h1>{page[1]}
        {C.grievanceName && <><h2>Complaints</h2><p>{C.grievanceName}{C.grievanceEmail && <>, <a href={`mailto:${C.grievanceEmail}`}>{C.grievanceEmail}</a></>}{C.grievancePhone && <>, <a href={`tel:${C.grievancePhone}`}>{C.grievancePhone}</a></>}</p></>}
      </Slide></article>
    </div>
  );
}

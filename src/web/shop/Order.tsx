import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { label } from "../../shared/constants.ts";
import { post, useApi } from "../api.ts";
import { useSession } from "../session.tsx";
import { BillPaper, Timeline, type BillDoc } from "../ui/BillPaper.tsx";
import { CopyButton } from "../ui/Copy.tsx";
import { Area, Confirm, Dialog, Field, Form, State, useToast } from "../ui/kit.tsx";
import { Loader } from "../ui/Mark.tsx";
import { PayPanel } from "./PayPanel.tsx";

const STEPS = ["placed", "confirmed", "packed", "shipped", "delivered"];

function Review({ item, onClose, onDone }: { item: BillDoc["items"][number]; onClose: () => void; onDone: () => Promise<void> }) {
  const [stars, setStars] = useState(5), [text, setText] = useState(""), toast = useToast();
  return <Dialog title={`Review ${item.name}`} onClose={onClose}><Form action="Post review" onCancel={onClose} onSubmit={async () => { await post("/account/reviews", { product_id: item.product_id, stars, body: text }); toast("Thank you for your review"); onClose(); await onDone(); }}>
    <Field label="Your rating" wide>{(id) => <div className="rate" role="radiogroup" id={id} aria-label="Stars">{[1, 2, 3, 4, 5].map((n) => <label key={n} className={n <= stars ? "on" : ""}><input type="radio" name="stars" checked={n === stars} onChange={() => setStars(n)} /><span className="sr">{n} {n === 1 ? "star" : "stars"}</span></label>)}</div>}</Field>
    <Area label="What should others know? (optional)" value={text} onChange={setText} maxLength={1000} />
  </Form></Dialog>;
}

export default function Order() {
  const { id } = useParams(), { me, ready } = useSession(), r = useApi<BillDoc>(me ? `/account/orders/${id}` : null), [ask, setAsk] = useState(false), [rate, setRate] = useState<BillDoc["items"][number] | null>(null), toast = useToast(), b = r.data;
  if (!ready) return <Loader full />;
  if (!me) return <Navigate to={`/login?next=/account/orders/${id}`} replace />;
  const at = STEPS.indexOf(b?.status ?? "");
  return (
    <div className="page">
      <State {...r} has={!!b} retry={r.reload}>
        {b && <>
          <nav className="crumbs" aria-label="Breadcrumb"><Link to="/account">Your orders</Link></nav>
          <h1>Order {b.number}</h1>
          {at >= 0 ? <ol className="steps">{STEPS.map((s, i) => <li key={s} className={i <= at ? "done" : ""} aria-current={i === at ? "step" : undefined}>{label(s)}</li>)}</ol> : b.kind === "invoice" && <p className="lead">This order was {b.status}.</p>}
          <PayPanel b={b} email={me.email} reload={r.reload} />
          {(b.courier || b.tracking) && <p className="paynote no-print"><strong>{b.courier || "Courier"}.</strong> {b.tracking && <>Tracking number {b.tracking}<CopyButton text={b.tracking} what="tracking number" /></>}</p>}
          <div className="actions no-print">
            <button className="btn" onClick={() => window.print()}>Print or save as PDF</button>
            {b.status === "placed" && b.payment_status === "unpaid" && !b.payment_ref && <button className="btn" onClick={() => setAsk(true)}>Cancel order</button>}
            <Link className="btn" to={`/account/tickets/new?kind=order&order=${b.id}`}>Get help with this order</Link>
            {b.status === "delivered" && <Link className="link" to={`/account/tickets/new?kind=return&order=${b.id}`}>Return or replace</Link>}
            {b.status === "delivered" && <Link className="link" to={`/account/tickets/new?kind=repair&order=${b.id}`}>Ask for a repair</Link>}
          </div>
          {b.status === "delivered" && b.items.some((i) => i.slug) && <section className="to-rate no-print"><h2>How were the parts?</h2><ul>{b.items.filter((i) => i.slug).map((i) => <li key={i.product_id}><Link to={`/shop/${i.slug}`}>{i.name}</Link><button className="btn" onClick={() => setRate(i)}>{i.reviewed ? "Change my review" : "Write a review"}</button></li>)}</ul></section>}
          <BillPaper b={b} />
          <section className="no-print"><h2>History</h2><Timeline events={b.events} /></section>
          {ask && <Confirm title="Cancel this order?" text="The parts go back into stock. You can order again any time." action="Cancel order" onClose={() => setAsk(false)} onYes={async () => { await post(`/account/orders/${b.id}/cancel`); toast("Order cancelled"); await r.reload(); }} />}
          {rate && <Review item={rate} onClose={() => setRate(null)} onDone={r.reload} />}
        </>}
      </State>
    </div>
  );
}

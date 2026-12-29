import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { label } from "../../shared/constants.ts";
import { post, useApi } from "../api.ts";
import { useSession } from "../session.tsx";
import { BillPaper, type BillDoc } from "../ui/BillPaper.tsx";
import { Confirm, State, useToast } from "../ui/kit.tsx";
import { Loader } from "../ui/Mark.tsx";
import { payOnline } from "./pay.ts";

const STEPS = ["placed", "confirmed", "packed", "shipped", "delivered"];

export default function Order() {
  const { id } = useParams(), { me, ready } = useSession(), r = useApi<BillDoc>(me ? `/account/orders/${id}` : null), [ask, setAsk] = useState(false), toast = useToast(), b = r.data;
  if (!ready) return <Loader full />;
  if (!me) return <Navigate to={`/login?next=/account/orders/${id}`} replace />;
  const at = STEPS.indexOf(b?.status ?? "");
  return (
    <div className="page">
      <State {...r} has={!!b} retry={r.reload}>
        {b && <>
          <nav className="crumbs" aria-label="Breadcrumb"><Link to="/account">Your orders</Link></nav>
          <h1>Order {b.number}</h1>
          {at >= 0 ? <ol className="steps">{STEPS.map((s, i) => <li key={s} className={i <= at ? "done" : ""} aria-current={i === at ? "step" : undefined}>{label(s)}</li>)}</ol> : <p className="lead">This order was {b.status}.</p>}
          <div className="actions no-print">
            {b.status === "placed" && b.payment_status === "unpaid" && b.payment_mode === "razorpay" && <button className="btn btn-main" onClick={() => payOnline(b.id, { name: b.customer_name, email: me.email, phone: b.phone }, () => { toast("Checking your payment"); setTimeout(() => void r.reload(), 2500); }).catch((e: Error) => toast(e.message))}>Pay now</button>}
            <button className="btn" onClick={() => window.print()}>Print or save as PDF</button>
            {b.status === "placed" && b.payment_status === "unpaid" && <button className="btn" onClick={() => setAsk(true)}>Cancel order</button>}
          </div>
          <BillPaper b={b} />
          {ask && <Confirm title="Cancel this order?" text="The parts go back into stock. You can order again any time." action="Cancel order" onClose={() => setAsk(false)} onYes={async () => { await post(`/account/orders/${b.id}/cancel`); toast("Order cancelled"); await r.reload(); }} />}
        </>}
      </State>
    </div>
  );
}

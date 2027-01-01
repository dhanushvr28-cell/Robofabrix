import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import { label, STATE_NAMES } from "../../shared/constants.ts";
import { patch, post, useApi } from "../api.ts";
import { day, inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { CodeInput, Resend } from "../ui/Code.tsx";
import { Empty, Form, Input, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Loader } from "../ui/Mark.tsx";

interface Row { id: number; number: string; bill_date: string; status: string; payment_status: string; payment_ref: string; names: string | null; total_paise: number; items: number }

/** For accounts made before the shop sent codes. */
function Confirm() {
  const { refresh } = useSession(), toast = useToast(), [sent, setSent] = useState(""), [code, setCode] = useState(""), ask = async () => setSent((await post<{ to?: string }>("/auth/verify")).to ?? "your email");
  return <section className="payto"><h2>Confirm your email</h2>{sent ? <><p>We sent a 6-digit code to <strong>{sent}</strong>. Look in your spam folder too.</p><Form action="Confirm" onSubmit={async () => { await post("/auth/verify", { code }); await refresh(); toast("Email confirmed"); }}><CodeInput value={code} onChange={setCode} /></Form><Resend send={ask} /></> : <><p>Order updates and password codes go to this address, so make sure it's yours.</p><Form action="Send me a code" onSubmit={ask} /></>}</section>;
}

export default function Account() {
  const { me, ready, refresh, config } = useSession(), toast = useToast(), orders = useApi<Row[]>(me ? "/account/orders" : null);
  const [f, setF] = useState({ name: "", phone: "", address: "", city: "", state: "", pincode: "" }), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  useEffect(() => { if (me) setF({ name: me.name, phone: me.phone ?? "", address: me.address ?? "", city: me.city ?? "", state: me.state ?? "", pincode: me.pincode ?? "" }); }, [me]);
  if (!ready) return <Loader full />;
  if (!me) return <Navigate to="/login?next=/account" replace />;
  return (
    <div className="page">
      <div className="band-head"><h1>Your account</h1><button className="btn" onClick={async () => { await post("/auth/logout"); await refresh(); }}>Sign out</button></div>
      {!me.email_verified && config.password_reset && <Confirm />}
      <nav className="tabs" aria-label="Your account"><a href="#orders">Orders</a><Link to="/account/tickets">Support tickets</Link><Link to="/saved">Saved parts</Link><a href="#details">Your details</a></nav>
      <h2 id="orders">Orders</h2>
      <State {...orders} has={!!orders.data} retry={orders.reload}>
        {orders.data?.length ? (
          <div className="table-wrap"><table className="table"><thead><tr><th>Order</th><th>Date</th><th>Status</th><th>Payment</th><th className="n">Total</th></tr></thead>
            <tbody>{orders.data.map((o) => <tr key={o.id}><td><Link to={`/account/orders/${o.id}`}>{o.number}</Link>{o.names && <small className="clip">{o.names}</small>}</td><td>{day(o.bill_date)}</td><td><Status v={o.status}>{label(o.status)}</Status></td><td><Status v={o.payment_status}>{o.payment_ref && o.payment_status === "unpaid" ? "Being checked" : label(o.payment_status)}</Status></td><td className="n">{inr(o.total_paise)}</td></tr>)}</tbody></table></div>
        ) : <Empty action={<Link className="btn btn-main" to="/shop">Browse parts</Link>}>You haven't ordered anything yet.</Empty>}
      </State>
      <h2 id="details">Your details</h2>
      <Form action="Save details" onSubmit={async () => { await patch("/account/profile", f); await refresh(); toast("Details saved"); }} extra={<Link className="link" to="/password">Change password</Link>}>
        <Input label="Full name" value={f.name} onChange={set("name")} required /><Input label="Phone" value={f.phone} onChange={set("phone")} type="tel" />
        <Input label="Address" value={f.address} onChange={set("address")} wide /><Input label="City" value={f.city} onChange={set("city")} /><Select label="State" value={f.state} onChange={set("state")} options={[["", "Choose a state"], ...STATE_NAMES.map((x) => [x, x] as const)]} /><Input label="PIN code" value={f.pincode} onChange={set("pincode")} inputMode="numeric" maxLength={6} />
      </Form>
    </div>
  );
}

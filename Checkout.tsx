import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { post } from "../api.ts";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { Empty, Form, Input, useToast } from "../ui/kit.tsx";
import { Loader } from "../ui/Mark.tsx";
import { useCartLines } from "./Layout.tsx";
import { payOnline } from "./pay.ts";

export default function Checkout() {
  const { me, ready, config, clearCart, count } = useSession(), { lines, total, loading, error, reload } = useCartLines(), go = useNavigate(), toast = useToast();
  const [f, setF] = useState({ name: "", phone: "", address: "", city: "", state: "", pincode: "", gstin: "" }), [mode, setMode] = useState("cod"), [placed, setPlaced] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  useEffect(() => { if (me) setF((o) => ({ ...o, name: me.name, phone: me.phone ?? "", address: me.address ?? "", city: me.city ?? "", state: me.state ?? "", pincode: me.pincode ?? "" })); }, [me]);
  if (!ready || loading || placed) return <Loader full />;
  if (!count) return <Empty action={<Link className="btn btn-main" to="/shop">Browse parts</Link>}>Your cart is empty.</Empty>;
  if (!lines.length) return error ? <Empty action={<button className="btn" onClick={() => void reload()}>Try again</button>}>{error}</Empty> : <Loader full />;
  if (!me) return <Empty action={<div className="actions"><Link className="btn btn-main" to="/login?next=/checkout">Sign in</Link><Link className="btn" to="/signup?next=/checkout">Create an account</Link></div>}>Sign in to place your order. Your cart will be waiting.</Empty>;
  const ship = total >= config.free_delivery_over_paise ? 0 : config.delivery_paise;
  const modes = [["cod", "Cash on delivery", "Pay when the parcel arrives."], ["bank_transfer", "Bank transfer or UPI", "We'll send payment details after we confirm the order."], ...(config.card_payments ? [["razorpay", "Pay online now", "Card, UPI or net banking, through Razorpay."]] : [])] as [string, string, string][];
  const place = async () => {
    const o = await post<{ id: number; number: string }>("/account/orders", { ...f, payment_mode: mode, items: lines.map((l) => ({ product_id: l.p.id, qty: l.qty })) });
    const open = () => { toast(`Order ${o.number} placed`); void go(`/account/orders/${o.id}`); };
    setPlaced(true);
    clearCart();
    if (mode === "razorpay") await payOnline(o.id, { name: f.name, email: me.email, phone: f.phone }, open).catch((e: Error) => { open(); toast(e.message); });
    else open();
  };
  return (
    <div className="checkout">
      <div>
        <h1>Checkout</h1>
        <Form action={mode === "razorpay" ? `Pay ${inr(total + ship)}` : `Place order for ${inr(total + ship)}`} onSubmit={place}>
          <Input label="Full name" value={f.name} onChange={set("name")} required autoComplete="name" />
          <Input label="Phone" value={f.phone} onChange={set("phone")} required type="tel" autoComplete="tel" />
          <Input label="Address" value={f.address} onChange={set("address")} required wide autoComplete="street-address" />
          <Input label="City" value={f.city} onChange={set("city")} required autoComplete="address-level2" />
          <Input label="State" value={f.state} onChange={set("state")} required autoComplete="address-level1" />
          <Input label="PIN code" value={f.pincode} onChange={set("pincode")} required inputMode="numeric" maxLength={6} autoComplete="postal-code" />
          <Input label="GSTIN (optional)" value={f.gstin} onChange={set("gstin")} maxLength={15} hint="For a business invoice" />
          <fieldset className="pay wide"><legend>How would you like to pay?</legend>{modes.map(([v, l, h]) => <label key={v} className={mode === v ? "on" : ""}><input type="radio" name="pay" checked={mode === v} onChange={() => setMode(v)} /><span>{l}<small>{h}</small></span></label>)}</fieldset>
        </Form>
      </div>
      <aside className="summary" aria-label="Order summary">
        <h2>Your order</h2>
        <ul>{lines.map(({ p, qty }) => <li key={p.id}><span>{p.name}<small>{qty} × {inr(p.price_paise)}</small></span><strong>{inr(p.price_paise * qty)}</strong></li>)}</ul>
        <dl><div><dt>Delivery</dt><dd>{ship ? inr(ship) : "Free"}</dd></div><div className="grand"><dt>Total, GST included</dt><dd>{inr(total + ship)}</dd></div></dl>
      </aside>
    </div>
  );
}

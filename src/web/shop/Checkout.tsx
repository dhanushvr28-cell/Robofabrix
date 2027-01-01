import { STATE_NAMES } from "../../shared/constants.ts";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { post } from "../api.ts";
import { inr } from "../format.ts";
import { taxNote, useSession } from "../session.tsx";
import { Empty, Form, Input, Select, useToast } from "../ui/kit.tsx";
import { Loader } from "../ui/Mark.tsx";
import { Count } from "../ui/motion.tsx";
import { useCartLines } from "./Layout.tsx";
import { PAY_NOTE, payOnline } from "./pay.ts";
import { ModeIcon, waysToPay } from "./PayPanel.tsx";

export default function Checkout() {
  const { me, ready, config, clearCart, count } = useSession(), { lines, total, loading, error, reload } = useCartLines(), go = useNavigate(), toast = useToast();
  const [f, setF] = useState({ name: "", phone: "", address: "", city: "", state: "", pincode: "", gstin: "" }), [pick, setMode] = useState(""), [placed, setPlaced] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  // Fills in what we know, and never replaces something the shopper has already typed.
  useEffect(() => { if (me) setF((o) => ({ ...o, name: o.name || me.name, phone: o.phone || (me.phone ?? ""), address: o.address || (me.address ?? ""), city: o.city || (me.city ?? ""), state: o.state || (me.state ?? ""), pincode: o.pincode || (me.pincode ?? "") })); }, [me]);
  if (!ready || loading || placed) return <Loader full />;
  if (!count) return <Empty action={<Link className="btn btn-main" to="/shop">Browse parts</Link>}>Your cart is empty.</Empty>;
  if (!lines.length) return error ? <Empty action={<button className="btn" onClick={() => void reload()}>Try again</button>}>{error}</Empty> : <Loader full />;
  if (!me) return <Empty action={<div className="actions"><Link className="btn btn-main" to="/login?next=/checkout">Sign in</Link><Link className="btn" to="/signup?next=/checkout">Create an account</Link></div>}>Sign in to place your order. Your cart will be waiting.</Empty>;
  const ship = total >= config.free_delivery_over_paise ? 0 : config.delivery_paise;
  const modes = waysToPay(config, total + ship), mode = modes.some(([m]) => m === pick) ? pick : (modes[0]?.[0] ?? "");
  const place = async () => {
    const o = await post<{ id: number; number: string }>("/account/orders", { ...f, state: config.ship_to === "state" ? config.state : f.state, payment_mode: mode, items: lines.map((l) => ({ product_id: l.p.id, qty: l.qty })) });
    const open = (note = `Order ${o.number} placed`) => { toast(note); void go(`/account/orders/${o.id}`); };
    setPlaced(true);
    clearCart();
    if (mode === "razorpay") await payOnline(o.id, { name: f.name, email: me.email, phone: f.phone }, (r) => open(PAY_NOTE[r])).catch((e: Error) => open(e.message));
    else open(mode === "cod" ? undefined : `Order ${o.number} placed. Now send the payment.`);
  };
  return (
    <div className="checkout">
      <div>
        <h1>Checkout</h1>
        <Form action={mode !== "cod" && mode !== "bank_transfer" ? `Place order and pay ${inr(total + ship)}` : `Place order for ${inr(total + ship)}`} onSubmit={place}>
          <h2 className="wide">Where should it go?</h2>
          <Input label="Full name" value={f.name} onChange={set("name")} required autoComplete="name" />
          <Input label="Phone" value={f.phone} onChange={set("phone")} required type="tel" autoComplete="tel" />
          <Input label="Address" value={f.address} onChange={set("address")} required wide autoComplete="street-address" />
          <Input label="City" value={f.city} onChange={set("city")} required autoComplete="address-level2" />
          {config.ship_to === "state" ? <Input label="State" value={config.state} onChange={() => {}} readOnly hint={`We deliver within ${config.state} for now`} /> : <Select label="State" value={f.state} onChange={set("state")} options={[["", "Choose a state"], ...STATE_NAMES.map((x) => [x, x] as const)]} />}
          <Input label="PIN code" value={f.pincode} onChange={set("pincode")} required inputMode="numeric" maxLength={6} autoComplete="postal-code" />
          {config.gstin && <Input label="GSTIN (optional)" value={f.gstin} onChange={set("gstin")} maxLength={15} hint="For a business invoice" />}
          <fieldset className="pay wide"><legend><h2>How would you like to pay?</h2></legend>{modes.map(([v, l, h]) => <label key={v} className={mode === v ? "on" : ""}><input type="radio" name="pay" checked={mode === v} onChange={() => setMode(v)} /><ModeIcon mode={v} /><span>{l}<small>{h}</small></span></label>)}</fieldset>
          <p className="wide fine">{mode === "razorpay" && "Your card details go straight to Razorpay. We never see or store them. "}By ordering you accept our <Link to="/policies/terms">terms</Link> and <Link to="/policies/returns">cancelling and returns policy</Link>.</p>
        </Form>
      </div>
      <aside className="summary" aria-label="Order summary">
        <h2>Your order</h2>
        <ul>{lines.map(({ p, qty }) => <li key={p.id}><span>{p.name}<small>{qty} × {inr(p.price_paise)}</small></span><strong><Count paise={p.price_paise * qty} /></strong></li>)}</ul>
        {ship > 0 && <p className="nudge">Add {inr(config.free_delivery_over_paise - total)} more for free delivery.<progress max={config.free_delivery_over_paise} value={total} aria-label="Progress to free delivery" /></p>}
        <dl><div><dt>Delivery</dt><dd>{ship ? inr(ship) : "Free"}</dd></div><div className="grand"><dt>Total, {taxNote(config)}</dt><dd><Count paise={total + ship} /></dd></div></dl>
        <p className="fine">Stuck? <Link to="/support">Get support</Link> or email <a href={`mailto:${config.email}`}>{config.email}</a>. Your cart stays saved.</p>
      </aside>
    </div>
  );
}

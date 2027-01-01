import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { post, useApi } from "../api.ts";
import { useSession } from "../session.tsx";
import { Area, Form, Input, Select } from "../ui/kit.tsx";
import { useCartLines } from "./Layout.tsx";
import type { ShopProduct } from "./types.ts";

const ASK = "Please send me a quotation for:\n";

export default function Contact() {
  const [sp] = useSearchParams(), { me, config } = useSession(), about = sp.get("about"), quote = sp.get("quote"), order = sp.get("order")?.slice(0, 40);
  const [f, setF] = useState({ name: "", phone: "", email: "", city: "", channel: sp.get("channel") === "academic" ? "academic" : "ecommerce", message: about ? `I'd like to know more about: ${about.slice(0, 200)}\n\n` : order ? `I need help with order ${order}:\n` : quote ? ASK : "" }), [code, setCode] = useState("");
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  useEffect(() => { if (me) setF((o) => ({ ...o, name: o.name || me.name, email: o.email || me.email, phone: o.phone || (me.phone ?? "") })); }, [me]);
  // A quote starts with the part the person was looking at, or else with their cart. It never overwrites what they typed.
  const part = useApi<ShopProduct>(quote && quote !== "cart" ? `/shop/products/${encodeURIComponent(quote)}` : null), { lines } = useCartLines(), filled = useRef(false);
  const list = !quote ? "" : quote !== "cart" ? part.data && `1 x ${part.data.name} (${part.data.sku})` : lines.map((l) => `${l.qty} x ${l.p.name} (${l.p.sku})`).join("\n").slice(0, 1800);
  useEffect(() => { if (list && !filled.current) { filled.current = true; setF((o) => (o.message === ASK ? { ...o, message: `${ASK}${list}\n` } : o)); } }, [list]);
  if (code) return <div className="page"><h1>{quote ? "Quote request sent" : "Enquiry sent"}</h1><p className="lead">Your reference is <strong>{code}</strong>. We'll reply by phone or email.</p><Link className="btn btn-main" to="/shop">Back to the shop</Link></div>;
  return (
    <div className="page two">
      <div>{order ? <><h1>Get help with order {order}</h1><p className="lead">Tell us what happened. If a part arrived damaged or wrong, say which one, and we'll reply with the next step.</p></> : quote ? <><h1>Get a quote</h1><p className="lead">List the parts and how many you need. We'll reply with a quotation.</p></> : <><h1>Tell us what you're building</h1><p className="lead">Paste a parts list, ask about stock, or order for your school or college.</p></>}<p>You can also write to <a href={`mailto:${config.email}`}>{config.email}</a>{config.phone && <> or call <a href={`tel:${config.phone}`}>{config.phone}</a></>}. Common questions are answered on the <Link to="/support">support page</Link>. For an order you've placed, a <Link to="/account/tickets/new">support ticket</Link> is quicker.</p></div>
      <Form action={quote ? "Send quote request" : "Send enquiry"} onSubmit={async () => setCode((await post<{ code: string }>("/shop/enquiries", f)).code)}>
        <Input label="Name" value={f.name} onChange={set("name")} required autoComplete="name" />
        <Input label="Phone" value={f.phone} onChange={set("phone")} required type="tel" autoComplete="tel" />
        <Input label="Email" value={f.email} onChange={set("email")} required type="email" autoComplete="email" />
        <Input label="City" value={f.city} onChange={set("city")} autoComplete="address-level2" />
        <Select label="This is about" value={f.channel} onChange={set("channel")} options={[["ecommerce", "Parts for myself or a company"], ["academic", "Parts for a school or college"]]} />
        <Area label={quote ? "Parts and quantities" : "Message"} value={f.message} onChange={set("message")} rows={7} required maxLength={2000} />
      </Form>
    </div>
  );
}

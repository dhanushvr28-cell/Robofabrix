import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { CHANNELS, label, PAYMENT_MODES, STATE_NAMES } from "../../shared/constants.ts";
import { post } from "../api.ts";
import { inr, toPaise, toRupees } from "../format.ts";
import { Area, Check, Form, Input, Select, useToast } from "../ui/kit.tsx";
import { Head } from "./bits.tsx";
import { ProductPicker } from "./Inventory.tsx";

interface Line { key: number; product_id: number | null; name: string; sku: string; stock: number | null; qty: string; price: string }

export default function BillNew() {
  const [sp] = useSearchParams(), go = useNavigate(), toast = useToast(), key = useRef(0);
  const [f, setF] = useState({ kind: sp.get("enquiry") ? "quotation" : "invoice", channel: sp.get("channel") === "academic" ? "academic" : "ecommerce", customer_type: sp.get("type") === "b2b" ? "b2b" : "b2c", customer_name: sp.get("name") ?? "", phone: sp.get("phone") ?? "", email: "", gstin: "", address: "", city: "", state: "", pincode: "", payment_mode: "", remarks: "" }), [paid, setPaid] = useState(false), [lines, setLines] = useState<Line[]>([]);
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v })), edit = (k: number, d: Partial<Line>) => setLines((l) => l.map((x) => (x.key === k ? { ...x, ...d } : x))), total = lines.reduce((a, l) => a + toPaise(l.price) * (Number(l.qty) || 0), 0), quote = f.kind === "quotation";
  return (
    <>
      <Head title={quote ? "New quotation" : "New bill"} />
      <Form action={quote ? "Save quotation" : "Create bill"} onCancel={() => void go(-1)} onSubmit={async () => {
        if (!lines.length) throw new Error("Add at least one item.");
        const id = Number(sp.get("enquiry"));
        const r = await post<{ id: number; number: string }>("/admin/bills", { ...f, payment_mode: quote ? "" : f.payment_mode, paid: !quote && paid, enquiry_id: Number.isInteger(id) && id > 0 ? id : null, items: lines.map((l) => ({ product_id: l.product_id, name: l.name, qty: Number(l.qty), unit_price_paise: toPaise(l.price) })) });
        toast(`${r.number} saved`); void go(`/admin/bills/${r.id}`, { replace: true });
      }}>
        <Select label="Make a" value={f.kind} onChange={set("kind")} options={[["invoice", "Bill (takes stock now)"], ["quotation", "Quotation (doesn't touch stock)"]]} /><Select label="Channel" value={f.channel} onChange={set("channel")} options={CHANNELS.map((c) => [c, label(c)] as const)} />
        <Input label="Customer" value={f.customer_name} onChange={set("customer_name")} required /><Input label="Phone" value={f.phone} onChange={set("phone")} type="tel" />
        <Select label="Customer type" value={f.customer_type} onChange={set("customer_type")} options={[["b2c", "B2C, a person"], ["b2b", "B2B, a business or college"]]} />{f.customer_type === "b2b" ? <Input label="GSTIN" value={f.gstin} onChange={set("gstin")} maxLength={15} /> : <Input label="Email" value={f.email} onChange={set("email")} type="email" />}
        <Input label="Address" value={f.address} onChange={set("address")} wide /><Input label="City" value={f.city} onChange={set("city")} /><Select label="State" value={f.state} onChange={set("state")} options={[["", "Not given"], ...STATE_NAMES.map((x) => [x, x] as const)]} /><Input label="PIN code" value={f.pincode} onChange={set("pincode")} maxLength={6} inputMode="numeric" />
        <h2 className="wide">Items</h2>
        <ProductPicker label="Add a product" onPick={(p) => setLines((l) => (l.some((x) => x.product_id === p.id) ? l.map((x) => (x.product_id === p.id ? { ...x, qty: String(Number(x.qty) + 1) } : x)) : [...l, { key: ++key.current, product_id: p.id, name: p.name, sku: p.sku, stock: p.quote_only ? null : p.stock, qty: "1", price: toRupees(p.price_paise) }]))} />
        <div className="wide"><button type="button" className="btn" onClick={() => setLines((l) => [...l, { key: ++key.current, product_id: null, name: "", sku: "", stock: null, qty: "1", price: "" }])}>Add a custom line</button></div>
        {lines.length > 0 && <div className="table-wrap wide"><table className="table lines"><thead><tr><th>Item</th><th className="n">Quantity</th><th className="n">Price each (₹)</th><th className="n">Amount</th><th><span className="sr">Remove</span></th></tr></thead>
          <tbody>{lines.map((l) => <tr key={l.key}><td>{l.product_id ? <>{l.name}<small className={!quote && l.stock !== null && Number(l.qty) > l.stock ? "bad" : ""}>{l.sku}{l.stock !== null && `, ${l.stock} in stock`}</small></> : <input aria-label="Item name" placeholder="Training, service or delivery" required value={l.name} onChange={(e) => edit(l.key, { name: e.target.value })} />}</td><td className="n"><input aria-label={`Quantity of ${l.name}`} type="number" min={1} step={1} required value={l.qty} onChange={(e) => edit(l.key, { qty: e.target.value })} /></td><td className="n"><input aria-label={`Price of ${l.name}`} type="number" min={0} step="0.01" required value={l.price} onChange={(e) => edit(l.key, { price: e.target.value })} /></td><td className="n">{inr(toPaise(l.price) * (Number(l.qty) || 0))}</td><td className="acts"><button type="button" className="icon" aria-label={`Remove ${l.name || "line"}`} onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))}><Trash2 size={17} /></button></td></tr>)}</tbody>
          <tfoot><tr><td colSpan={3}>Total</td><td className="n">{inr(total)}</td><td /></tr></tfoot></table></div>}
        {!quote && <><Select label="Payment method" value={f.payment_mode} onChange={set("payment_mode")} options={[["", "Not decided"], ...PAYMENT_MODES.filter((m) => m !== "razorpay").map((m) => [m, label(m)] as const)]} /><Check label="Already paid" checked={paid} onChange={setPaid} /></>}
        <Area label="Remarks" value={f.remarks} onChange={set("remarks")} maxLength={1000} />
      </Form>
    </>
  );
}

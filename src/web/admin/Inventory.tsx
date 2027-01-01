import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { MODELS, MOVEMENTS, type ModelKind } from "../../shared/constants.ts";
import { call, del, patch, post, qs, useApi, useDebounced } from "../api.ts";
import { day, inr, inr0, num, todayIST, toPaise, toRupees } from "../format.ts";
import { useSession } from "../session.tsx";
import { Area, Check, Confirm, Dialog, Empty, Field, Form, Input, Pager, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Picture } from "../ui/Picture.tsx";
import { Act, Head, Stats } from "./bits.tsx";
import { allPages, readExcel, saveExcel } from "./excel.ts";

interface P { id: number; sku: string; slug: string; name: string; category: string; art: string; hsn: string; description: string; specs: [string, string][]; price_paise: number; mrp_paise: number | null; cost_paise: number | null; gst_rate: number; stock: number; low_stock_at: number; quote_only: boolean; published: boolean; image_key: string | null; model: ModelKind | "" }
interface Sum { skus: number; units: number; value_paise: number; low: number; out: number; no_cost: number; quote_only: number }
export interface Pick { id: number; sku: string; name: string; price_paise: number; stock: number; quote_only: boolean }

export function ProductPicker({ onPick, label = "Product" }: { onPick: (p: Pick) => void; label?: string }) {
  const [q, setQ] = useState(""), d = useDebounced(q.trim()), r = useApi<Pick[]>(d ? `/admin/products/pick?search=${encodeURIComponent(d)}` : null);
  return (
    <Field label={label} wide>{(id) => <div className="picker"><input id={id} type="search" placeholder="Type a name or SKU" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      {d && r.data && <ul>{r.data.length ? r.data.map((p) => <li key={p.id}><button type="button" onClick={() => { onPick(p); setQ(""); }}>{p.name}<small>{p.sku}, {p.quote_only ? "made to order" : `${p.stock} in stock`}</small></button></li>) : <li className="none">No product matches.</li>}</ul>}</div>}</Field>
  );
}

const KIND: Record<string, string> = { purchase: "Stock received", return: "Returned by a customer", wastage: "Damaged or wasted", adjustment: "Count correction" };

function StockDialog({ start, onClose, onDone }: { start?: Pick; onClose: () => void; onDone: () => void }) {
  const [p, setP] = useState<Pick | undefined>(start), [f, setF] = useState({ kind: "purchase", qty: "", cost: "", note: "", date: todayIST() }), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v })), toast = useToast();
  return (
    <Dialog title="Update stock" onClose={onClose}>
      <Form action="Save stock" onCancel={onClose} onSubmit={async () => {
        if (!p) throw new Error("Choose a product first.");
        const r = await post<{ stock: number }>("/admin/stock", { product_id: p.id, kind: f.kind, qty: Number(f.qty), unit_cost_paise: f.kind === "purchase" && f.cost ? toPaise(f.cost) : null, note: f.note, moved_on: f.date });
        toast(`${p.name}: ${r.stock} in stock`); onDone(); onClose();
      }}>
        {p ? <div className="picked wide"><span>{p.name}<small>{p.sku}, {p.stock} in stock now</small></span><button type="button" className="link" onClick={() => setP(undefined)}>Change</button></div> : <ProductPicker onPick={setP} />}
        <Select label="What happened?" value={f.kind} onChange={set("kind")} options={MOVEMENTS.map((m) => [m, KIND[m]!] as const)} />
        <Input label="Quantity" type="number" step={1} min={f.kind === "adjustment" ? undefined : 1} value={f.qty} onChange={set("qty")} required hint={f.kind === "adjustment" ? "Use a minus sign to take stock away" : undefined} />
        {f.kind === "purchase" && <Input label="Purchase price per unit (₹)" type="number" step="0.01" min={0} value={f.cost} onChange={set("cost")} hint="Without GST. Updates the average cost." />}
        <Input label="Date" type="date" value={f.date} max={todayIST()} onChange={set("date")} required />
        <Input label="Note" value={f.note} onChange={set("note")} maxLength={300} placeholder="Supplier, batch or reason" wide />
      </Form>
    </Dialog>
  );
}

function ProductDialog({ p, onClose, onDone }: { p?: P; onClose: () => void; onDone: () => void }) {
  const cats = useApi<{ name: string }[]>("/admin/categories"), toast = useToast(), file = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ name: p?.name ?? "", sku: p?.sku ?? "", category: p?.category ?? "", hsn: p?.hsn ?? "", price: toRupees(p?.price_paise), mrp: toRupees(p?.mrp_paise), cost: toRupees(p?.cost_paise), gst: String(p?.gst_rate ?? 18), stock: "0", low: String(p?.low_stock_at ?? 10), description: p?.description ?? "", model: p?.model ?? "", specs: p?.specs.map(([k, v]) => `${k}: ${v}`).join("\n") ?? "" });
  const [quote, setQuote] = useState(p?.quote_only ?? false), [pub, setPub] = useState(p?.published ?? true), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  return (
    <Dialog title={p ? "Edit product" : "Add a product"} wide onClose={onClose}>
      <Form action={p ? "Save product" : "Add product"} onCancel={onClose} onSubmit={async () => {
        const specs = f.specs.split("\n").filter((l) => l.trim()).map((l) => { const i = l.indexOf(":"); if (i < 1 || !l.slice(i + 1).trim()) throw new Error(`Write each specification as "Name: value". Check the line "${l.trim()}".`); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; });
        const data = { name: f.name, sku: f.sku, category: f.category, hsn: f.hsn, description: f.description, specs, price_paise: toPaise(f.price), mrp_paise: f.mrp === "" ? null : toPaise(f.mrp), cost_paise: f.cost === "" ? null : toPaise(f.cost), gst_rate: Number(f.gst), low_stock_at: Number(f.low), quote_only: quote, published: pub, model: f.model };
        const id = p ? (await patch(`/admin/products/${p.id}`, data), p.id) : (await post<{ id: number }>("/admin/products", { ...data, stock: Number(f.stock) })).id;
        const img = file.current?.files?.[0];
        if (img) { const fd = new FormData(); fd.append("image", img); await call("POST", `/admin/products/${id}/image`, fd).catch((e: Error) => { onDone(); throw new Error(`The product is saved, but the image wasn't: ${e.message}`); }); }
        toast(p ? "Product saved" : "Product added"); onDone(); onClose();
      }}>
        <Input label="Name" value={f.name} onChange={set("name")} required maxLength={200} wide />
        <Input label="SKU" value={f.sku} onChange={set("sku")} required maxLength={60} />
        <Field label="Category" hint="Pick one or type a new one">{(id) => <><input id={id} list="cats" value={f.category} onChange={(e) => set("category")(e.target.value)} required maxLength={80} /><datalist id="cats">{cats.data?.map((c) => <option key={c.name} value={c.name} />)}</datalist></>}</Field>
        <Input label="Selling price (₹)" type="number" step="0.01" min={0} value={f.price} onChange={set("price")} required hint="What the customer pays. It includes GST once you have a GSTIN." />
        <Input label="Printed price, MRP (₹)" type="number" step="0.01" min={0} value={f.mrp} onChange={set("mrp")} hint="Optional. Shown struck through when it's higher. Use only the real printed price." />
        <Input label="Purchase price (₹)" type="number" step="0.01" min={0} value={f.cost} onChange={set("cost")} hint="Without GST. Needed for profit figures." />
        <Input label="GST rate (%)" type="number" step="0.01" min={0} max={40} value={f.gst} onChange={set("gst")} required /><Input label="HSN code" value={f.hsn} onChange={set("hsn")} inputMode="numeric" maxLength={8} />
        {!p && <Input label="Opening stock" type="number" step={1} min={0} value={f.stock} onChange={set("stock")} required />}
        <Input label="Warn when stock is at or below" type="number" step={1} min={0} value={f.low} onChange={set("low")} required />
        <Area label="Description" value={f.description} onChange={set("description")} maxLength={4000} />
        <Area label="Specifications" hint="One per line, for example: Voltage: 6 V" rows={5} value={f.specs} onChange={set("specs")} />
        <Select label="3D model" value={f.model} onChange={set("model")} options={[["", "None, show the photo"], ...Object.entries(MODELS)]} hint="Floats in the product's image box" />
        <Field label={p?.image_key ? "Replace photo" : "Photo"} hint="JPG, PNG or WebP, up to 3 MB" wide>{(id) => <input id={id} ref={file} type="file" accept="image/jpeg,image/png,image/webp" />}</Field>
        <Check label="Made to order (shoppers ask for a quote)" checked={quote} onChange={setQuote} /><Check label="Show in the shop" checked={pub} onChange={setPub} />
      </Form>
    </Dialog>
  );
}

const HEADERS = ["Name", "SKU", "Category", "HSN", "Selling price", "Purchase price", "GST %", "Stock", "Warn at", "Description"];
function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const file = useRef<HTMLInputElement>(null), [out, setOut] = useState("");
  return (
    <Dialog title="Import products from Excel" onClose={onClose}>
      <p className="lead">Use one row per product with these columns: {HEADERS.join(", ")}. SKUs that already exist are skipped.</p>
      {out ? <><p>{out}</p><div className="actions"><button className="btn btn-main" onClick={onClose}>Done</button></div></> : (
        <Form action="Import products" onCancel={onClose} extra={<Act className="link" run={() => saveExcel("import-template", [], HEADERS.map((h) => [h, () => ""] as const).map(([h, v]) => [h, v] as [string, () => string]))}>Download a template</Act>} onSubmit={async () => {
          const x = file.current?.files?.[0]; if (!x) throw new Error("Choose an .xlsx file.");
          const rows = await readExcel(x).catch(() => { throw new Error("That file couldn't be read. Save it as .xlsx and try again."); });
          const head = (rows[0] ?? []).map((h) => String(h ?? "").trim().toLowerCase()), at = (r: unknown[], h: string) => r[head.indexOf(h.toLowerCase())], missing = ["Name", "SKU", "Category", "Selling price"].filter((h) => !head.includes(h.toLowerCase()));
          if (missing.length) throw new Error(`These columns are missing: ${missing.join(", ")}.`);
          const text = (v: unknown) => String(v ?? "").trim(), n = (v: unknown, d: number) => (v === null || v === undefined || v === "" ? d : Number(v));
          const list = rows.slice(1).filter((r) => r.some((c) => c !== null && c !== "")).map((r) => ({ name: text(at(r, "Name")), sku: text(at(r, "SKU")), category: text(at(r, "Category")), hsn: text(at(r, "HSN")), price_paise: Math.round(n(at(r, "Selling price"), NaN) * 100), cost_paise: text(at(r, "Purchase price")) === "" ? null : Math.round(Number(at(r, "Purchase price")) * 100), gst_rate: n(at(r, "GST %"), 18), stock: n(at(r, "Stock"), 0), low_stock_at: n(at(r, "Warn at"), 10), description: text(at(r, "Description")) }));
          const bad = list.findIndex((r) => !r.name || !r.sku || !r.category || !Number.isFinite(r.price_paise) || !Number.isFinite(r.cost_paise ?? 0) || !Number.isInteger(r.stock));
          if (bad >= 0) throw new Error(`Row ${bad + 2} has a missing or wrong value. Nothing was imported.`);
          if (!list.length) throw new Error("The file has no products.");
          let added = 0; const skipped: string[] = [];
          for (let i = 0; i < list.length; i += 500) { const r = await post<{ added: number; skipped: string[] }>("/admin/products/import", { rows: list.slice(i, i + 500) }); added += r.added; skipped.push(...r.skipped); }
          onDone(); setOut(`${added} added.${skipped.length ? ` ${skipped.length} skipped because the SKU already exists: ${skipped.slice(0, 20).join(", ")}.` : ""}`);
        }}><Field label="Excel file" wide>{(id) => <input id={id} ref={file} type="file" accept=".xlsx" required />}</Field></Form>
      )}
    </Dialog>
  );
}

function HistoryTab() {
  const [page, setPage] = useState(1), r = useApi<{ items: { id: number; kind: string; qty: number; unit_cost_paise: number | null; note: string; moved_on: string; name: string; sku: string; by: string | null }[]; page: number; pages: number }>(`/admin/stock/history${qs({ page })}`);
  return <State {...r} has={!!r.data} retry={r.reload}><div className="table-wrap"><table className="table"><thead><tr><th>Date</th><th>Product</th><th>What happened</th><th className="n">Change</th><th className="n">Unit cost</th><th>Note</th><th>By</th></tr></thead><tbody>{r.data?.items.map((m) => <tr key={m.id}><td>{day(m.moved_on)}</td><td>{m.name}<small>{m.sku}</small></td><td><Status v={m.kind}>{{ opening: "Opening stock", sale: "Sold", ...KIND }[m.kind]}</Status></td><td className="n">{m.qty > 0 ? `+${num(m.qty)}` : num(m.qty)}</td><td className="n">{m.unit_cost_paise === null ? "" : inr(m.unit_cost_paise)}</td><td>{m.note}</td><td>{m.by ?? ""}</td></tr>)}</tbody></table></div>{r.data && <Pager {...r.data} onPage={setPage} />}</State>;
}
function FastTab() {
  const r = useApi<{ id: number; name: string; sku: string; category: string; stock: number; sold: number; days_left: number }[]>("/admin/inventory/fast");
  return <State {...r} has={!!r.data} retry={r.reload}>{r.data?.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Product</th><th>Category</th><th className="n">Sold in 30 days</th><th className="n">In stock</th><th className="n">Lasts about</th></tr></thead><tbody>{r.data.map((p) => <tr key={p.id}><td>{p.name}<small>{p.sku}</small></td><td>{p.category}</td><td className="n">{num(p.sold)}</td><td className="n">{num(p.stock)}</td><td className="n">{p.stock ? <span className={p.days_left < 14 ? "warn" : ""}>{num(p.days_left)} days</span> : <span className="bad">Out now</span>}</td></tr>)}</tbody></table></div> : <Empty>Nothing sold in the past 30 days.</Empty>}</State>;
}

export default function Inventory() {
  const { me } = useSession(), toast = useToast(), [sp, setSp] = useSearchParams(), show = sp.get("show") ?? "", [q, setQ] = useState(sp.get("search") ?? ""), search = useDebounced(q), [cat, setCat] = useState(""), [page, setPage] = useState(1), [tab, setTab] = useState<"all" | "fast" | "history">("all");
  const [stock, setStock] = useState<Pick | true | null>(sp.get("do") === "stock" ? true : null), [edit, setEdit] = useState<P | true | null>(null), [gone, setGone] = useState<P | null>(null), [imp, setImp] = useState(false);
  const sum = useApi<Sum>("/admin/inventory/summary"), cats = useApi<{ slug: string; name: string }[]>("/admin/categories"), path = (p: number, size?: number) => `/admin/products${qs({ search, category: cat, show, page: p, size })}`, list = useApi<{ items: P[]; total: number; page: number; pages: number }>(path(page));
  const urlSearch = sp.get("search");
  useEffect(() => { if (urlSearch !== null) { setQ(urlSearch); setTab("all"); } }, [urlSearch]);
  useEffect(() => setPage(1), [search, cat, show]);
  const setShow = (v: string) => { setTab("all"); setSp(v ? { show: v } : {}); }, done = () => { void list.reload(); void sum.reload(); void cats.reload(); }, s = sum.data;
  return (
    <>
      <Head title="Inventory"><button className="btn" onClick={() => setStock(true)}>Update stock</button><button className="btn btn-main" onClick={() => setEdit(true)}>Add product</button></Head>
      {s && <Stats items={[{ label: "Products", value: num(s.skus), onClick: () => setShow(""), on: !show && tab === "all" }, { label: "Units in stock", value: num(s.units) }, { label: "Stock value at cost", value: inr0(s.value_paise), note: s.no_cost ? `${s.no_cost} without a purchase price` : undefined }, { label: "Running low", value: <span className="warn">{num(s.low)}</span>, onClick: () => setShow("low"), on: show === "low" }, { label: "Out of stock", value: <span className="bad">{num(s.out)}</span>, onClick: () => setShow("out"), on: show === "out" }]} />}
      <div className="tabs" role="tablist">{([["all", "All products"], ["fast", "Fast moving"], ["history", "Stock history"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === "fast" && <FastTab />}{tab === "history" && <HistoryTab />}
      {tab === "all" && <>
        <div className="filters"><input type="search" aria-label="Search products" placeholder="Name, SKU, HSN, category or description" value={q} onChange={(e) => setQ(e.target.value)} /><select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{cats.data?.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select><select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}><option value="">All items</option><option value="low">Running low</option><option value="out">Out of stock</option><option value="quote">Made to order</option><option value="no_cost">No purchase price</option><option value="hidden">Hidden from the shop</option></select>
          <span className="push" /><button className="btn" onClick={() => setImp(true)}>Import Excel</button><Act run={async () => saveExcel("inventory", await allPages<P>((p) => path(p, 1000)), [["Name", (p) => p.name, 40], ["SKU", (p) => p.sku], ["Category", (p) => p.category, 24], ["HSN", (p) => p.hsn], ["Selling price", (p) => p.price_paise / 100], ["Purchase price", (p) => (p.cost_paise === null ? "" : p.cost_paise / 100)], ["GST %", (p) => p.gst_rate], ["Stock", (p) => p.stock], ["Warn at", (p) => p.low_stock_at], ["Description", (p) => p.description, 60]])}>Export Excel</Act></div>
        <State {...list} has={!!list.data} retry={list.reload}>
          {list.data?.items.length ? <div className="table-wrap"><table className="table"><thead><tr><th className="pic">Photo</th><th>Product</th><th>Category</th><th>HSN</th><th className="n">In stock</th><th className="n">Purchase price</th><th className="n">Selling price</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{list.data.items.map((p) => { const st = p.quote_only ? "quote" : p.stock === 0 ? "out" : p.stock <= p.low_stock_at ? "low" : "in"; return (
              <tr key={p.id}><td className="pic"><Picture {...p} still /></td><td>{p.name}<small>{p.sku}{!p.published && ", hidden from the shop"}</small></td><td>{p.category}</td><td>{p.hsn}</td><td className="n">{p.quote_only ? "" : <button className="link" onClick={() => setStock(p)} aria-label={`Update stock of ${p.name}, now ${p.stock}`}>{num(p.stock)}</button>}</td><td className="n">{p.cost_paise === null ? <span className="warn">Not set</span> : inr(p.cost_paise)}</td><td className="n">{p.quote_only ? "On request" : inr(p.price_paise)}</td>
                <td><Status v={st}>{{ quote: "Made to order", out: "Out of stock", low: "Running low", in: "In stock" }[st]}</Status></td><td className="acts"><button className="icon" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}><Pencil size={17} /></button>{me?.role === "admin" && <button className="icon" aria-label={`Remove ${p.name}`} onClick={() => setGone(p)}><Trash2 size={17} /></button>}</td></tr>); })}</tbody></table></div> : <Empty action={<button className="btn" onClick={() => { setQ(""); setCat(""); setShow(""); }}>Show all products</button>}>No products match these filters.</Empty>}
          {list.data && <Pager {...list.data} onPage={setPage} />}
        </State>
      </>}
      {stock && <StockDialog start={stock === true ? undefined : stock} onClose={() => setStock(null)} onDone={done} />}
      {edit && <ProductDialog p={edit === true ? undefined : edit} onClose={() => setEdit(null)} onDone={done} />}
      {imp && <ImportDialog onClose={() => setImp(false)} onDone={done} />}
      {gone && <Confirm title={`Remove ${gone.name}?`} text="It leaves the shop and the inventory list. Past bills keep it." action="Remove product" onClose={() => setGone(null)} onYes={async () => { await del(`/admin/products/${gone.id}`); toast("Product removed"); done(); }} />}
    </>
  );
}

import { useEffect, useRef, useState } from "react";
import { tip, writeModel, type ModelFile } from "../../shared/model-file.ts";
import { call, del, useApi } from "../api.ts";
import { stamp } from "../format.ts";
import { readStep } from "../step/read.ts";
import { Area, Confirm, Dialog, Empty, Field, Form, Input, State, useToast } from "../ui/kit.tsx";
import { Gear } from "../ui/Mark.tsx";
import { Model3D } from "../ui/Model3D.tsx";
import { Head } from "./bits.tsx";
import { ProductPicker, type Pick } from "./Inventory.tsx";

interface D { id: number; title: string; text: string; model_key: string; product: string | null; on_sale: boolean | null; created_at: string; by: string | null }

const mm = (m: ModelFile) => { const [x, y, z] = m.size.map((v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10)); return `${x} × ${z} mm, ${y} mm tall`; };

function PostDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ title: "", text: "" }), [part, setPart] = useState<Pick>(), [model, setModel] = useState<ModelFile>(), [state, setState] = useState<"" | "reading" | string>(""), job = useRef<AbortController>(null), toast = useToast(), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  useEffect(() => () => job.current?.abort(), []);
  const open = async (file?: File) => {
    job.current?.abort(); setModel(undefined); setState("");
    if (!file) return;
    const c = (job.current = new AbortController()); setState("reading");
    // Most CAD programs draw with z pointing up and the web draws with y, so start with the design tipped upright.
    try { const m = tip(await readStep(file, c.signal), "x"); if (c.signal.aborted) return; setModel(m); setState(""); setF((o) => ({ ...o, title: o.title || file.name.replace(/\.(step|stp)$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 80) })); }
    catch (e) { if (!c.signal.aborted) setState((e as Error).message); }
  };
  return (
    <Dialog title="Post a design" wide onClose={onClose}>
      <Form action="Post design" onCancel={onClose} onSubmit={async () => {
        if (state === "reading") throw new Error("Wait for the design to finish opening.");
        if (!model) throw new Error("Choose a STEP file first.");
        const fd = new FormData(); fd.append("title", f.title); fd.append("text", f.text); fd.append("product_id", part ? String(part.id) : ""); // Zipped first, because Vercel refuses uploads over 4.5 MB.
        const zipped = await new Response(new Blob([writeModel(model)]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
        if (zipped.size > 4_000_000) throw new Error("This design is too large. Leave out small parts and export it again.");
        fd.append("model", zipped);
        await call("POST", "/admin/banners", fd); toast("Design posted"); onDone(); onClose();
      }}>
        <Field label="STEP file" hint="A .step or .stp file, up to 60 MB. It opens on this computer and isn't uploaded. Shoppers get a view-only copy." wide>{(id) => <input id={id} type="file" accept=".step,.stp,.STEP,.STP" onChange={(e) => void open(e.target.files?.[0])} />}</Field>
        {state === "reading" && <div className="wide view-box" role="status"><Gear /><p>Opening the design. A large file can take a minute.</p></div>}
        {state && state !== "reading" && <p className="wide form-error" role="alert">{state}</p>}
        {model && <div className="wide view-box"><Model3D source={model} name="your design" turn disc />
          <div className="view-tools"><span>{mm(model)}</span><div className="actions"><button type="button" className="btn" onClick={() => setModel(tip(model, "x"))}>Tip forward</button><button type="button" className="btn" onClick={() => setModel(tip(model, "z"))}>Tip sideways</button></div></div></div>}
        <Input label="Title" value={f.title} onChange={set("title")} required maxLength={80} wide />
        <Area label="Short text" value={f.text} onChange={set("text")} maxLength={240} rows={2} hint="One or two sentences. You can leave it empty." />
        {part ? <div className="field wide"><strong>Button opens this part</strong><div className="picked"><span>{part.name}<small>{part.sku}</small></span><button type="button" className="link" onClick={() => setPart(undefined)}>Change</button></div></div> : <div className="wide"><ProductPicker label="Part the button opens (optional)" onPick={setPart} /><small>Without one, the button opens an enquiry about this design.</small></div>}
      </Form>
    </Dialog>
  );
}

export default function Banner() {
  const r = useApi<{ most: number; items: D[] }>("/admin/banners"), [post, setPost] = useState(false), [gone, setGone] = useState<D | null>(null), toast = useToast(), full = !!r.data && r.data.items.length >= r.data.most, add = <button className="btn btn-main" disabled={full} onClick={() => setPost(true)}>Post a design</button>;
  return (
    <>
      <Head title="Banner">{add}</Head>
      <p className="lead">These designs turn in the banner at the top of the home page, newest first. {full ? `It holds ${r.data!.most}, so remove one before you post another.` : "When none are posted, it shows the four-wheel chassis kit."}</p>
      <State {...r} has={!!r.data} retry={r.reload}>
        {r.data?.items.length ? <ul className="designs">{r.data.items.map((d) => (
          <li key={d.id} className="glass design">
            <div className="view"><Model3D source={`/media/${d.model_key}` as const} name={d.title} turn /></div>
            <h2>{d.title}</h2>{d.text && <p>{d.text}</p>}
            <small>{d.product ? (d.on_sale ? `Button opens ${d.product}` : `${d.product} isn't in the shop now, so the button opens an enquiry`) : "Button opens an enquiry"}</small>
            <small>Posted {stamp(d.created_at)}{d.by && ` by ${d.by}`}</small>
            <button className="btn" onClick={() => setGone(d)}>Remove design</button>
          </li>))}</ul> : <Empty action={<button className="btn" onClick={() => setPost(true)}>Choose a STEP file</button>}>No designs posted yet.</Empty>}
      </State>
      {post && <PostDialog onClose={() => setPost(false)} onDone={() => void r.reload()} />}
      {gone && <Confirm title={`Remove ${gone.title}?`} text="It leaves the home page straight away. To show it again, post the STEP file again." action="Remove design" onClose={() => setGone(null)} onYes={async () => { await del(`/admin/banners/${gone.id}`); toast("Design removed"); await r.reload(); }} />}
    </>
  );
}

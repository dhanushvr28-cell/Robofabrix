import { Pause, Play } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { ModelKind } from "../../shared/constants.ts";
import { useApi } from "../api.ts";
import { useSession } from "../session.tsx";
import { TURN } from "../three/speed.ts";
import { Loader } from "../ui/Mark.tsx";
import { Model3D } from "../ui/Model3D.tsx";
import type { Design, ShopItem } from "./types.ts";

const LABELS: { part: string; kind: ModelKind; text: string; dx: number; dy: number }[] = [
  { part: "deck", kind: "chassis-4wd", text: "Chassis kit", dx: -0.02, dy: -0.1 }, { part: "motor-11", kind: "bo-motor", text: "BO motor", dx: -0.1, dy: -0.12 }, { part: "wheel11", kind: "wheel-65", text: "65 mm wheel", dx: 0.06, dy: 0.17 },
];

/** Shown while no design is posted: the chassis kit, which comes apart so you can pick a part. */
function Kit({ items }: { items: ShopItem[] }) {
  const [apart, setApart] = useState(false), box = useRef<HTMLDivElement>(null);
  return (
    <>
      <div className="banner-text">
        <h1>Chassis and motors that bolt together</h1>
        <p>Decks, wheels and BO gear motors made to fit each other. Take this robot base apart to see what's inside, then order the part you need.</p>
        <div className="actions"><Link className="btn btn-main btn-big" to="/shop">Shop parts</Link><button type="button" className="btn btn-big" aria-pressed={apart} onClick={() => setApart(!apart)}>{apart ? "Put it together" : "Take it apart"}</button></div>
      </div>
      <div className={apart ? "banner-model apart" : "banner-model"} ref={box}>
        <Model3D source="chassis-4wd" name="the four-wheel chassis kit" turn disc apart={apart} onFrame={(spot) => {
          LABELS.forEach((l) => {
            const el = box.current?.querySelector<HTMLElement>(`[data-part="${l.part}"]`), p = spot(l.part);
            if (el) { el.style.left = `${Math.min(0.86, Math.max(0.14, p.x + l.dx)) * 100}%`; el.style.top = `${Math.min(0.94, Math.max(0.05, p.y + l.dy)) * 100}%`; }
          });
        }} />
        {LABELS.map((l) => { const p = items.find((i) => i.model === l.kind); return p && <Link key={l.part} data-part={l.part} className="callout" to={`/shop/${p.slug}`} tabIndex={apart ? 0 : -1} aria-hidden={!apart}>{l.text}</Link>; })}
      </div>
    </>
  );
}

/** The designs the admin posted, newest first. Each makes one full turn, then the next one comes in. */
function Designs({ list }: { list: Design[] }) {
  const [at, setAt] = useState(0), [ready, setReady] = useState(false), [paused, setPaused] = useState(false), [busy, setBusy] = useState(false), calm = useReducedMotion(), d = list[at % list.length]!, many = list.length > 1;
  const show = (i: number) => { if (i !== at) { setReady(false); setAt(i); } };
  useEffect(() => {
    if (!many || !ready || paused || busy || calm) return;
    const t = setTimeout(() => show((at + 1) % list.length), TURN);
    return () => clearTimeout(t);
  }, [at, many, ready, paused, busy, calm, list.length]);
  // Pointing at the banner, or reaching it with the keyboard, holds the design that's showing.
  const hold = { onPointerEnter: () => setBusy(true), onPointerLeave: () => setBusy(false), onFocus: () => setBusy(true), onBlur: () => setBusy(false) };
  return (
    <>
      <div className="banner-text" {...hold}>
        <h1 key={d.id}>{d.title}</h1>
        {d.text && <p>{d.text}</p>}
        <div className="actions">
          {d.slug ? <Link className="btn btn-main btn-big" to={`/shop/${d.slug}`}>Shop this part</Link> : <Link className="btn btn-main btn-big" to={`/contact?about=${encodeURIComponent(d.title)}`}>Ask about this design</Link>}
          <Link className="btn btn-big" to="/shop">See all parts</Link>
        </div>
      </div>
      <div className="banner-model" {...hold}><Model3D key={d.id} source={`/media/${d.model_key}`} name={d.title} turn disc onReady={() => setReady(true)} /></div>
      {many && <div className="banner-tabs" {...hold}>
        <div className="chips" role="group" aria-label="New designs">{list.map((x, i) => <button key={x.id} type="button" className="chip" aria-pressed={x === d} onClick={() => show(i)}>{x.title}</button>)}</div>
        {!calm && <button type="button" className="icon" aria-label={paused ? "Play the designs" : "Pause the designs"} title={paused ? "Play" : "Pause"} onClick={() => setPaused(!paused)}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>}
      </div>}
    </>
  );
}

export function Banner({ items }: { items: ShopItem[] }) {
  const { data, loading } = useApi<Design[]>("/shop/banners"), { me } = useSession();
  let inside: ReactNode;
  if (data?.length) inside = <Designs list={data} />;
  else if (loading) inside = <Loader label="Loading the banner" />;
  else inside = <Kit items={items} />;
  return (
    <section className="stage" aria-label="New designs">
      <div className="glass banner">
        {inside}
        {me?.role === "admin" && <Link className="btn banner-edit" to="/admin/banner">Post or remove designs</Link>}
      </div>
    </section>
  );
}

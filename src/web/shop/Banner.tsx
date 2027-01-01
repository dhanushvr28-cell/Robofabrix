import { Pause, Play } from "lucide-react";
import { useMotionValue, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from "motion/react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import type { ModelKind } from "../../shared/constants.ts";
import { useApi } from "../api.ts";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { TURN } from "../three/speed.ts";
import { Loader } from "../ui/Mark.tsx";
import { Magnetic, Slide, useDirection } from "../ui/motion.tsx";
import { Model3D } from "../ui/Model3D.tsx";
import type { Design, ShopItem } from "./types.ts";

const LABELS: { part: string; kind: ModelKind; text: string; dx: number; dy: number }[] = [
  { part: "deck", kind: "chassis-4wd", text: "Chassis kit", dx: -0.02, dy: -0.1 }, { part: "motor-11", kind: "bo-motor", text: "BO motor", dx: -0.1, dy: -0.12 }, { part: "wheel11", kind: "wheel-65", text: "65 mm wheel", dx: 0.06, dy: 0.17 },
];

/** True while the hero is held in place, which is when scrolling can drive it. Short screens and reduced motion turn that off. */
const held = (hero: HTMLElement | null) => !!hero?.firstElementChild && getComputedStyle(hero.firstElementChild).position === "sticky";

/** Shown while no design is posted: the chassis kit. Scrolling takes it apart, and then every part can be picked. */
function Kit({ items, hero }: { items: ShopItem[]; hero: RefObject<HTMLElement | null> }) {
  const box = useRef<HTMLDivElement>(null), apart = useMotionValue(0), [open, setOpen] = useState(false), { scrollYProgress } = useScroll({ target: hero, offset: ["start start", "end end"] });
  const follow = (p: number) => { if (held(hero.current)) apart.set(Math.min(1, Math.max(0, (p - 0.1) / 0.55))); };
  useMotionValueEvent(scrollYProgress, "change", follow);
  useMotionValueEvent(apart, "change", (v) => setOpen(v > 0.45));
  const toggle = () => {
    const h = hero.current;
    if (!h || !held(h)) return apart.set(open ? 0 : 1);
    const top = h.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: open ? 0 : top + (h.offsetHeight - window.innerHeight) * 0.72, behavior: "smooth" });
  };
  const parts = LABELS.flatMap((l) => { const p = items.find((i) => i.model === l.kind); return p ? [{ ...l, p }] : []; });
  return (
    <>
      <div className="banner-text swap">
        <div className={open ? "swap-off" : ""} inert={open}>
          <h1>Chassis and motors that bolt together</h1>
          <p>Decks, wheels and BO gear motors made to fit each other. Take this robot base apart to see what's inside, then order the part you need.</p>
          <div className="actions"><Magnetic><Link className="btn btn-main btn-big" to="/shop">Shop parts</Link></Magnetic><Magnetic><button type="button" className="btn btn-big" onClick={toggle}>Take it apart</button></Magnetic></div>
        </div>
        <div className={open ? "" : "swap-off"} inert={!open}>
          <h2>Buy the kit, or just the part you need</h2>
          {parts.length > 0 && <ul className="hero-parts">{parts.map(({ p, part }) => <li key={part}><Link to={`/shop/${p.slug}`}><span>{p.name}</span><strong>{p.quote_only ? "Price on request" : inr(p.price_paise)}</strong></Link></li>)}</ul>}
          <div className="actions"><Magnetic><Link className="btn btn-main btn-big" to="/shop">Shop parts</Link></Magnetic><Magnetic><button type="button" className="btn btn-big" onClick={toggle}>Put it together</button></Magnetic></div>
        </div>
      </div>
      <div className={open ? "banner-model apart" : "banner-model"} ref={box}>
        <Model3D source="chassis-4wd" name="the four-wheel chassis kit" turn disc apart={apart} onFrame={(spot) => {
          LABELS.forEach((l) => {
            const el = box.current?.querySelector<HTMLElement>(`[data-part="${l.part}"]`), p = spot(l.part);
            if (el) { el.style.left = `${Math.min(0.86, Math.max(0.14, p.x + l.dx)) * 100}%`; el.style.top = `${Math.min(0.94, Math.max(0.05, p.y + l.dy)) * 100}%`; }
          });
        }} />
        {parts.map(({ p, part, text }) => <Link key={part} data-part={part} className="callout" to={`/shop/${p.slug}`} tabIndex={open ? 0 : -1} aria-hidden={!open}>{text}</Link>)}
      </div>
    </>
  );
}

/** The designs the admin posted, newest first. Each makes one full turn, then the next one comes in. */
function Designs({ list, hero }: { list: Design[]; hero: RefObject<HTMLElement | null> }) {
  const { scrollYProgress } = useScroll({ target: hero, offset: ["start start", "end start"] }), spin = useTransform(scrollYProgress, [0, 1], [0, Math.PI]); // scrolling past gives the design half a turn
  const [at, setAt] = useState(0), [ready, setReady] = useState(false), [paused, setPaused] = useState(false), [busy, setBusy] = useState(false), calm = useReducedMotion(), d = list[at % list.length]!, many = list.length > 1, dir = useDirection(at);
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
      <div className="banner-text" {...hold}><Slide id={d.id} dir={dir} className="banner-slide">
        <h1>{d.title}</h1>
        {d.text && <p>{d.text}</p>}
        <div className="actions">
          {d.slug ? <Link className="btn btn-main btn-big" to={`/shop/${d.slug}`}>Shop this part</Link> : <Link className="btn btn-main btn-big" to={`/contact?about=${encodeURIComponent(d.title)}`}>Ask about this design</Link>}
          <Link className="btn btn-big" to="/shop">See all parts</Link>
        </div></Slide>
      </div>
      <div className="banner-model" {...hold}><Model3D key={d.id} source={`/media/${d.model_key}`} name={d.title} turn disc spin={calm ? undefined : spin} onReady={() => setReady(true)} /></div>
      {many && <div className="banner-tabs" {...hold}>
        <div className="chips" role="group" aria-label="New designs">{list.map((x, i) => <button key={x.id} type="button" className="chip" aria-pressed={x === d} onClick={() => show(i)}>{x.title}</button>)}</div>
        {!calm && <button type="button" className="icon" aria-label={paused ? "Play the designs" : "Pause the designs"} title={paused ? "Play" : "Pause"} onClick={() => setPaused(!paused)}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>}
      </div>}
    </>
  );
}

export function Banner({ items }: { items: ShopItem[] }) {
  const { data, loading } = useApi<Design[]>("/shop/banners"), { me } = useSession(), hero = useRef<HTMLElement>(null);
  let inside: ReactNode;
  if (data?.length) inside = <Designs list={data} hero={hero} />;
  else if (loading) inside = <Loader label="Loading the banner" />;
  else inside = <Kit items={items} hero={hero} />;
  return (
    <section ref={hero} className={data?.length ? "hero" : "hero hero-pin"} aria-label="New designs">
      <div className="stage"><div className="glass banner">
        {inside}
        {me?.role === "admin" && <Link className="btn banner-edit" to="/admin/banner">Post or remove designs</Link>}
      </div></div>
    </section>
  );
}

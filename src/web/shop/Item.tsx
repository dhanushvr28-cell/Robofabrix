import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion, useDragControls, type PanInfo } from "motion/react";
import { useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useApi } from "../api.ts";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { Heart } from "lucide-react";
import { Status, useToast } from "../ui/kit.tsx";
import { SPRING } from "../ui/motion.tsx";
import { Picture } from "../ui/Picture.tsx";
import { overCart, Qty, useCartDrawer, useQty } from "./Layout.tsx";
import { AVAIL, type ShopItem, type ShopProduct } from "./types.ts";

/** Opens out from one button into a quantity picker, and closes back into it. */
export function AddToCart({ p, big }: { p: ShopItem; big?: boolean }) {
  const { cart } = useSession(), setQty = useQty(p), drawer = useCartDrawer(), qty = cart[p.id] ?? 0, cls = big ? "btn btn-main btn-big" : "btn", pop = { initial: { opacity: 0, scale: 0.8 }, animate: { opacity: 1, scale: 1 }, transition: SPRING };
  if (p.quote_only) return <Link className={cls} to={`/contact?about=${encodeURIComponent(`${p.name} (${p.sku})`)}`}>Ask for a quote</Link>;
  if (qty) return <motion.div key="in" className="in-cart" {...pop}><Qty p={p} qty={qty} onQty={setQty} /><motion.button type="button" className="link" initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ ...SPRING, delay: 0.05 }} onClick={drawer.open}>View cart</motion.button></motion.div>;
  return <motion.button key="add" type="button" className={cls} {...pop} disabled={p.availability === "out"} onClick={() => setQty(1)}>{p.availability === "out" ? "Out of stock" : "Add to cart"}</motion.button>;
}

/** With a mouse, the picture can be picked up and dropped on the cart. The button does the same for touch and keyboard. */
function DragToCart({ p, children }: { p: ShopItem; children: ReactNode }) {
  const { cart } = useSession(), setQty = useQty(p), drawer = useCartDrawer(), toast = useToast(), moved = useRef(false), grip = useDragControls(), [mouse] = useState(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
  if (!mouse || p.quote_only || p.availability === "out") return <>{children}</>;
  const drop = (_: unknown, i: PanInfo) => {
    drawer.drag(false);
    setTimeout(() => { moved.current = false; });
    if (!overCart(i.point.x - window.scrollX, i.point.y - window.scrollY)) return;
    const have = cart[p.id] ?? 0;
    if (have >= p.max_qty) return toast(`Only ${p.max_qty} available`);
    setQty(have + 1); toast(`${p.name} added to your cart`);
  };
  return <motion.div className="drag" title="Drag onto the cart, or click to open" drag dragControls={grip} dragListener={false} onPointerDown={(e) => { if (e.button === 0) grip.start(e, { distanceThreshold: 6 }); }} dragSnapToOrigin dragElastic={1} dragMomentum={false} dragTransition={{ bounceStiffness: 520, bounceDamping: 34 }} whileDrag={{ scale: 0.72 }} onDragStart={() => { moved.current = true; drawer.drag(true); }} onDragEnd={drop} onClickCapture={(e) => { if (moved.current) { e.preventDefault(); e.stopPropagation(); } }}>{children}</motion.div>;
}

/** The price, with the printed price struck through when ours is lower. */
export const Price = ({ p }: { p: ShopItem }) => (p.quote_only ? <>On request</> : <>{inr(p.price_paise)}{!!p.mrp_paise && p.mrp_paise > p.price_paise && <><s><span className="sr">Printed price </span>{inr(p.mrp_paise)}</s><em className="off">{Math.round((1 - p.price_paise / p.mrp_paise) * 100)}% off</em></>}</>);
export const Stars = ({ n, count }: { n: number | null; count?: number }) => (n ? <span className="stars" role="img" aria-label={`${n} out of 5 stars${count ? `, ${count} ${count === 1 ? "review" : "reviews"}` : ""}`}><i style={{ "--n": n } as never} />{count !== undefined && <small>{n} ({count})</small>}</span> : null);
export function Save({ p }: { p: ShopItem }) {
  const { saved, save } = useSession(), on = saved.includes(p.id);
  return <button type="button" className={on ? "icon save on" : "icon save"} aria-pressed={on} aria-label={on ? `Remove ${p.name} from saved parts` : `Save ${p.name} for later`} title={on ? "Saved" : "Save for later"} onClick={() => save(p.id, !on)}><Heart size={19} /></button>;
}

export function Item({ p }: { p: ShopItem }) {
  const [open, setOpen] = useState(false), id = useId(), more = useApi<ShopProduct>(open ? `/shop/products/${p.slug}` : null);
  return (
    <motion.li layout="position" transition={SPRING} className={open ? "item is-open" : "item"}>
      <DragToCart p={p}><Link to={`/shop/${p.slug}`} className="item-pic" tabIndex={-1} aria-hidden="true" draggable={false}><Picture {...p} /></Link></DragToCart>
      <Save p={p} />
      <h3><Link to={`/shop/${p.slug}`}>{p.name}</Link></h3>
      {p.reviews > 0 && <Stars n={p.stars} count={p.reviews} />}
      <div className="item-state"><Status v={p.availability}>{AVAIL[p.availability]}</Status><button type="button" className="more" aria-expanded={open} aria-controls={id} aria-label={`Details of ${p.name}`} onClick={() => setOpen(!open)}>Details<ChevronDown size={17} aria-hidden="true" /></button></div>
      <div id={id}>
        <AnimatePresence initial={false}>{open && <motion.div className="item-more" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={SPRING}>
          {more.data ? <div><p>{more.data.description}</p><dl>{more.data.specs.slice(0, 5).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div> : <p role="status">{more.error ?? "Loading details"}</p>}
        </motion.div>}</AnimatePresence>
      </div>
      <div className="item-buy"><strong className="item-price"><Price p={p} /></strong><AddToCart p={p} /></div>
    </motion.li>
  );
}

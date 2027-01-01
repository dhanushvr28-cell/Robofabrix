import { FileText, Heart, Minus, Plus, Search, ShoppingCart, User, X } from "lucide-react";
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import { createContext, Suspense, useContext, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { qs, useApi } from "../api.ts";
import { inr } from "../format.ts";
import { homeOf, taxNote, useSession } from "../session.tsx";
import { useToast } from "../ui/kit.tsx";
import { Loader, Mark } from "../ui/Mark.tsx";
import { Count, Magnetic, MenuIcon, SPRING } from "../ui/motion.tsx";
import { Picture } from "../ui/Picture.tsx";
import { ThemeButton } from "../ui/theme.tsx";
import type { ShopItem, ShopList } from "./types.ts";

const CartCtx = createContext<{ open: () => void; /** Shows or hides the spot where a dragged part can be dropped. */ drag: (on: boolean) => void }>({ open: () => {}, drag: () => {} });
export const useCartDrawer = () => useContext(CartCtx);

/** True when a point on screen is over the cart button or the drop spot under it. */
export const overCart = (x: number, y: number) => [...document.querySelectorAll("[data-cart]")].some((el) => { const r = el.getBoundingClientRect(); return x > r.left - 16 && x < r.right + 16 && y > r.top - 16 && y < r.bottom + 16; });

/** Changes how many of a part are in the cart. Taking the last one out can be undone. */
export function useQty(p: ShopItem) {
  const { cart, setQty } = useSession(), toast = useToast();
  return (n: number) => {
    const had = cart[p.id] ?? 0;
    setQty(p.id, n);
    if (n <= 0 && had) toast(`${p.name} removed`, { label: "Undo", run: () => setQty(p.id, had) });
  };
}

function CartLine({ p, qty, onClose }: { p: ShopItem; qty: number; onClose: () => void }) {
  const setQty = useQty(p);
  return (
    <motion.li layout="position" initial={{ opacity: 0, height: 0, x: 60 }} animate={{ opacity: 1, height: "auto", x: 0 }} exit={{ opacity: 0, height: 0, x: 60 }} transition={SPRING}>
      <div>
        <div className="thumb"><Picture {...p} still /></div>
        <div><Link to={`/shop/${p.slug}`} onClick={onClose}>{p.name}</Link><Qty p={p} qty={qty} onQty={setQty} />{qty > p.max_qty && <small className="bad">Only {p.max_qty} available</small>}</div>
        <strong><Count paise={p.price_paise * qty} /></strong>
      </div>
    </motion.li>
  );
}

export function useCartLines() {
  const { cart, setQty } = useSession(), toast = useToast();
  const ids = Object.keys(cart), path = ids.length ? `/shop/products${qs({ ids: ids.join(",") })}` : null;
  const r = useApi<ShopList>(path);
  // A part that has left the shop since it was added can't be ordered, so take it out of the cart and say so.
  useEffect(() => {
    if (!r.data || !path || r.from !== path) return;
    const sold = new Set(r.data.items.filter((p) => !p.quote_only).map((p) => p.id)), gone = ids.map(Number).filter((id) => !sold.has(id));
    if (!gone.length) return;
    gone.forEach((id) => setQty(id, 0));
    toast(gone.length === 1 ? "A part in your cart is no longer sold online, so we took it out" : `${gone.length} parts in your cart are no longer sold online, so we took them out`);
  }, [r.data, r.from, path]);
  const lines = ids.length ? (r.data?.items ?? []).filter((p) => cart[p.id]).map((p) => ({ p, qty: cart[p.id]! })) : [];
  return { lines, total: lines.reduce((a, l) => a + l.p.price_paise * l.qty, 0), loading: r.loading && ids.length > 0 && !r.data, error: r.error, reload: r.reload };
}

export function Qty({ p, qty, onQty }: { p: ShopItem; qty: number; onQty: (n: number) => void }) {
  return (
    <div className="qty">
      <button type="button" aria-label={`Remove one ${p.name}`} onClick={() => onQty(qty - 1)}><Minus size={16} /></button>
      <span aria-live="polite"><motion.b key={qty} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.16 }}>{qty}</motion.b></span>
      <button type="button" aria-label={`Add one ${p.name}`} disabled={qty >= p.max_qty} onClick={() => onQty(qty + 1)}><Plus size={16} /></button>
    </div>
  );
}

function CartDrawer({ onClose }: { onClose: () => void }) {
  const { count, config } = useSession(), { lines, total, loading, error, reload } = useCartLines(), go = useNavigate(), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab") return;
      const f = [...(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled),a[href]") ?? []), ...document.querySelectorAll<HTMLElement>(".toast button")];
      if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === box.current)) { e.preventDefault(); f.at(-1)?.focus(); }
      else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0]?.focus(); }
    };
    document.addEventListener("keydown", k);
    return () => { document.removeEventListener("keydown", k); back?.focus(); };
  }, [onClose]);
  return (
    <>
      <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.aside ref={box} tabIndex={-1} className="drawer" role="dialog" aria-modal="true" aria-label="Your cart" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", stiffness: 420, damping: 42 }}>
        <header><h2>Your cart</h2><button className="icon" aria-label="Close cart" onClick={onClose}><X size={20} /></button></header>
        {count === 0 ? <div className="empty"><p>Your cart is empty.</p><button className="btn" onClick={() => { onClose(); void go("/shop"); }}>Browse parts</button></div> : loading ? <Loader /> : error && !lines.length ? <div className="empty"><p>{error}</p><button className="btn" onClick={() => void reload()}>Try again</button></div> : (
          <ul className="cart-lines">
            <AnimatePresence initial={false}>
              {lines.map(({ p, qty }) => <CartLine key={p.id} p={p} qty={qty} onClose={onClose} />)}
            </AnimatePresence>
          </ul>
        )}
        {lines.length > 0 && <footer><p><span>Total, {taxNote(config)}</span><strong><Count paise={total} /></strong></p><button className="btn btn-main btn-full" onClick={() => { onClose(); void go("/checkout"); }}>Go to checkout</button></footer>}
      </motion.aside>
    </>
  );
}

/** Floats over every shop page, except where there is already a form to finish. On a part's page it asks about that part. */
function QuoteButton() {
  const { pathname } = useLocation(), part = /^\/shop\/([^/]+)$/.exec(pathname)?.[1], { scrollY } = useScroll(), [small, setSmall] = useState(false);
  // Scrolling down folds it into its icon so it covers less. Scrolling up, pointing at it or tabbing to it opens it again.
  useMotionValueEvent(scrollY, "change", (y) => { const was = scrollY.getPrevious() ?? 0; if (y < 120 || y < was - 4) setSmall(false); else if (y > was + 4) setSmall(true); });
  if (/^\/(contact|checkout|account|policies)/.test(pathname)) return null;
  return <div className="quote-spot no-print"><Magnetic><Link className={small ? "quote is-small" : "quote"} aria-label="Get quote" to={`/contact${qs({ quote: part ?? "cart" })}`}><span><FileText size={19} aria-hidden="true" /><em>Get quote</em></span></Link></Magnetic></div>;
}

const TITLES: [RegExp, string][] = [[/^\/shop/, "Shop parts"], [/^\/about/, "About us"], [/^\/support/, "Support"], [/^\/contact/, "Contact"], [/^\/checkout/, "Checkout"], [/^\/saved/, "Saved parts"], [/^\/account/, "Your account"], [/^\/policies/, "Policies"]];
const titleFor = (path: string) => { const t = TITLES.find(([r]) => r.test(path)); return t ? `${t[1]} | Robofabrix` : "Robofabrix"; };

export function ShopLayout() {
  const { me, count, config, saved } = useSession(), [drag, setDrag] = useState(false), [cart, setCart] = useState(false), [menu, setMenu] = useState(false), [q, setQ] = useState(""), go = useNavigate(), loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); setMenu(false); document.title = titleFor(loc.pathname); }, [loc.pathname]);
  const { scrollYProgress } = useScroll();
  const [api] = useState(() => ({ open: () => setCart(true), drag: setDrag })), [close] = useState(() => () => setCart(false));
  const links = [["/shop", "Shop"], ["/about", "About"], ["/support", "Support"], ["/contact", "Contact"]] as const;
  return (
    <CartCtx.Provider value={api}>
      <a className="skip" href="#main">Skip to content</a>
      {config.info.announcement && <p className="announce no-print">{config.info.announcement}</p>}
      <header className="top">
        <motion.i className="read" aria-hidden="true" style={{ scaleX: scrollYProgress }} />
        <Link to="/" className="brand" aria-label="Robofabrix home"><Mark size={38} /><span>Robofabrix</span></Link>
        <nav aria-label="Main" className={menu ? "open" : ""}>
          {links.map(([to, l]) => <NavLink key={to} to={to}>{({ isActive }) => <>{isActive && <motion.i layoutId="nav" className="nav-on" transition={SPRING} />}<span>{l}</span></>}</NavLink>)}
        </nav>
        <form role="search" className="search" onSubmit={(e) => { e.preventDefault(); void go(`/shop${qs({ search: q.trim() })}`); }}>
          <Search size={17} aria-hidden="true" /><input type="search" aria-label="Search parts" placeholder="Search parts or SKU" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        <div className="top-actions">
          <Link className="icon-text" to={me ? homeOf(me.role) : "/login"} aria-label={me ? "Your account" : "Sign in"}><User size={19} aria-hidden="true" /><span>{me ? { customer: "Account", technician: "Technician", admin: "Admin panel", employee: "Admin panel" }[me.role] : "Sign in"}</span></Link>
          {saved.length > 0 && <Link className="icon-text icon-saved" to="/saved" aria-label={`Saved parts, ${saved.length}`}><Heart size={19} aria-hidden="true" /><b>{saved.length}</b></Link>}
          <button data-cart className={drag ? "icon-text cart-target" : "icon-text"} onClick={api.open} aria-label={`Cart, ${count} items`}><ShoppingCart size={19} aria-hidden="true" /><span>Cart</span>{count > 0 && <motion.b key={count} initial={{ scale: 1.5 }} animate={{ scale: 1 }}>{count}</motion.b>}</button>
          <ThemeButton /><button className="icon menu-btn" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><MenuIcon open={menu} /></button>
        </div>
      </header>
      <main id="main"><Suspense fallback={<Loader full />}><Outlet /></Suspense></main>
      <footer className="foot glass">
        <div><Link to="/" className="brand"><Mark size={38} /><span>Robofabrix</span></Link><p>Robot chassis, wheels and motors.</p></div>
        <div><h2>Shop</h2><Link to="/shop">All parts</Link><Link to="/shop?sort=best">Best sellers</Link><Link to="/account">Your orders</Link><Link to="/saved">Saved parts</Link><Link to="/contact?quote=cart">Get a quote</Link></div>
        <div><h2>Help</h2><Link to="/support">Support</Link><Link to="/account/tickets">Support tickets</Link><Link to="/policies/delivery">Delivery</Link><Link to="/policies/returns">Cancelling and returns</Link></div>
        <div><h2>Company</h2><Link to="/about">About us</Link><Link to="/policies/privacy">Privacy</Link><Link to="/policies/terms">Terms</Link><Link to="/technician">Technician sign in</Link><Link to="/staff">Admin sign in</Link></div>
        <div><h2>Contact</h2><a href={`mailto:${config.email}`}>{config.email}</a>{config.phone && <a href={`tel:${config.phone}`}>{config.phone}</a>}{config.address && <p>{config.address}</p>}<Link to="/contact">Send an enquiry</Link></div>
      </footer>
      <QuoteButton />
      <AnimatePresence>{drag && <motion.div data-cart className="drop" aria-hidden="true" initial={{ y: -30, opacity: 0, scale: 0.9 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={SPRING}><ShoppingCart size={26} />Drop here to add</motion.div>}</AnimatePresence>
      <AnimatePresence>{cart && <CartDrawer onClose={close} />}</AnimatePresence>
    </CartCtx.Provider>
  );
}

import { FileText, Menu, Minus, Plus, Search, ShoppingCart, User, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { createContext, Suspense, useContext, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { qs, useApi } from "../api.ts";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { useToast } from "../ui/kit.tsx";
import { Loader, Mark } from "../ui/Mark.tsx";
import { Picture } from "../ui/Picture.tsx";
import { ThemeButton } from "../ui/theme.tsx";
import type { ShopItem, ShopList } from "./types.ts";

const CartCtx = createContext<{ open: () => void }>({ open: () => {} });
export const useCartDrawer = () => useContext(CartCtx);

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
      <span aria-live="polite">{qty}</span>
      <button type="button" aria-label={`Add one ${p.name}`} disabled={qty >= p.max_qty} onClick={() => onQty(qty + 1)}><Plus size={16} /></button>
    </div>
  );
}

function CartDrawer({ onClose }: { onClose: () => void }) {
  const { setQty, count } = useSession(), { lines, total, loading, error, reload } = useCartLines(), go = useNavigate(), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab") return;
      const f = [...(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled),a[href]") ?? [])];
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
              {lines.map(({ p, qty }) => (
                <motion.li key={p.id} layout exit={{ opacity: 0, height: 0 }}>
                  <div className="thumb"><Picture {...p} still /></div>
                  <div><Link to={`/shop/${p.slug}`} onClick={onClose}>{p.name}</Link><Qty p={p} qty={qty} onQty={(n) => setQty(p.id, n)} />{qty > p.max_qty && <small className="bad">Only {p.max_qty} available</small>}</div>
                  <strong>{inr(p.price_paise * qty)}</strong>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
        {lines.length > 0 && <footer><p><span>Total, GST included</span><strong>{inr(total)}</strong></p><button className="btn btn-main btn-full" onClick={() => { onClose(); void go("/checkout"); }}>Go to checkout</button></footer>}
      </motion.aside>
    </>
  );
}

/** Floats over every shop page, except where there is already a form to finish. On a part's page it asks about that part. */
function QuoteButton() {
  const { pathname } = useLocation(), part = /^\/shop\/([^/]+)$/.exec(pathname)?.[1];
  if (/^\/(contact|checkout)/.test(pathname)) return null;
  return <Link className="quote no-print" to={`/contact${qs({ quote: part ?? "cart" })}`}><span><FileText size={19} aria-hidden="true" />Get quote</span></Link>;
}

export function ShopLayout() {
  const { me, count, config } = useSession(), [cart, setCart] = useState(false), [menu, setMenu] = useState(false), [q, setQ] = useState(""), go = useNavigate(), loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); setMenu(false); }, [loc.pathname]);
  const [api] = useState(() => ({ open: () => setCart(true) })), [close] = useState(() => () => setCart(false));
  const links = [["/shop", "Shop"], ["/contact", "Contact"]] as const;
  return (
    <CartCtx.Provider value={api}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <Link to="/" className="brand" aria-label="Robofabrix home"><Mark /><span>Robofabrix</span></Link>
        <nav aria-label="Main" className={menu ? "open" : ""}>
          {links.map(([to, l]) => <NavLink key={to} to={to}>{({ isActive }) => <>{isActive && <motion.i layoutId="nav" className="nav-on" transition={{ duration: 0.2 }} />}<span>{l}</span></>}</NavLink>)}
        </nav>
        <form role="search" className="search" onSubmit={(e) => { e.preventDefault(); void go(`/shop${qs({ search: q.trim() })}`); }}>
          <Search size={17} aria-hidden="true" /><input type="search" aria-label="Search parts" placeholder="Search parts or SKU" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        <div className="top-actions">
          <Link className="icon-text" to={me ? (me.role === "customer" ? "/account" : "/admin") : "/login"}><User size={19} aria-hidden="true" /><span>{me ? (me.role === "customer" ? "Account" : "Admin panel") : "Sign in"}</span></Link>
          <button className="icon-text" onClick={api.open} aria-label={`Cart, ${count} items`}><ShoppingCart size={19} aria-hidden="true" /><span>Cart</span>{count > 0 && <motion.b key={count} initial={{ scale: 1.5 }} animate={{ scale: 1 }}>{count}</motion.b>}</button>
          <ThemeButton /><button className="icon menu-btn" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={22} /> : <Menu size={22} />}</button>
        </div>
      </header>
      <main id="main"><Suspense fallback={<Loader full />}><Outlet /></Suspense></main>
      <footer className="foot glass">
        <div><Link to="/" className="brand"><Mark size={30} /><span>Robofabrix</span></Link><p>Robot chassis, wheels and motors.</p></div>
        <div><h2>Shop</h2><Link to="/shop">All parts</Link><Link to="/account">Your orders</Link></div>
        <div><h2>Contact</h2><a href={`mailto:${config.email}`}>{config.email}</a>{config.phone && <a href={`tel:${config.phone}`}>{config.phone}</a>}{config.address && <p>{config.address}</p>}<Link to="/contact">Send an enquiry</Link></div>
        <div><h2>Team</h2><Link to="/staff">Staff sign in</Link></div>
      </footer>
      <QuoteButton />
      <AnimatePresence>{cart && <CartDrawer onClose={close} />}</AnimatePresence>
    </CartCtx.Provider>
  );
}

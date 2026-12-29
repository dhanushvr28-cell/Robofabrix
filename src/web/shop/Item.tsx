import { Link } from "react-router";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { Status } from "../ui/kit.tsx";
import { Picture } from "../ui/Picture.tsx";
import { Qty, useCartDrawer } from "./Layout.tsx";
import { AVAIL, type ShopItem } from "./types.ts";

export function AddToCart({ p, big }: { p: ShopItem; big?: boolean }) {
  const { cart, setQty } = useSession(), drawer = useCartDrawer(), qty = cart[p.id] ?? 0, cls = big ? "btn btn-main btn-big" : "btn";
  if (p.quote_only) return <Link className={cls} to={`/contact?about=${encodeURIComponent(`${p.name} (${p.sku})`)}`}>Ask for a quote</Link>;
  if (qty) return <div className="in-cart"><Qty p={p} qty={qty} onQty={(n) => setQty(p.id, n)} /><button type="button" className="link" onClick={drawer.open}>View cart</button></div>;
  return <button type="button" className={cls} disabled={p.availability === "out"} onClick={() => setQty(p.id, 1)}>{p.availability === "out" ? "Out of stock" : "Add to cart"}</button>;
}

export function Item({ p }: { p: ShopItem }) {
  return (
    <li className="item">
      <Link to={`/shop/${p.slug}`} className="item-pic" tabIndex={-1} aria-hidden="true"><Picture {...p} /></Link>
      <h3><Link to={`/shop/${p.slug}`}>{p.name}</Link></h3>
      <Status v={p.availability}>{AVAIL[p.availability]}</Status>
      <div className="item-buy"><strong>{p.quote_only ? "Price on request" : inr(p.price_paise)}</strong><AddToCart p={p} /></div>
    </li>
  );
}

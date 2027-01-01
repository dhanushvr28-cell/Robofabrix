import { Headset, RotateCcw, Truck, Wallet } from "lucide-react";
import { useEffect } from "react";
import { Link, useParams } from "react-router";
import { useApi } from "../api.ts";
import { day, inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { State, Status } from "../ui/kit.tsx";
import { Picture } from "../ui/Picture.tsx";
import { AddToCart, Item, Price, Save, Stars } from "./Item.tsx";
import { waysToPay } from "./PayPanel.tsx";
import { AVAIL, type ShopList, type ShopProduct } from "./types.ts";

export default function Product() {
  const { slug } = useParams(), { config } = useSession(), r = useApi<ShopProduct>(`/shop/products/${slug}`), p = r.data?.slug === slug ? r.data : undefined;
  const more = useApi<ShopList>(p ? `/shop/products?category=${p.category_slug}` : null), reviews = useApi<{ id: number; stars: number; body: string; created_at: string; name: string }[]>(p ? `/shop/products/${p.slug}/reviews` : null);
  useEffect(() => { if (p) document.title = `${p.name} | Robofabrix`; }, [p]);
  const others = more.data?.items.filter((x) => x.id !== p?.id).slice(0, 4) ?? [];
  return (
    <State {...r} has={!!p} retry={r.reload}>
      {p && <>
        <nav className="crumbs" aria-label="Breadcrumb"><Link to="/shop">All parts</Link><Link to={`/shop?category=${p.category_slug}`}>{p.category}</Link></nav>
        <article className="product">
          <div className="product-pic"><Picture {...p} turn /></div>
          <div>
            <h1>{p.name}</h1>
            {p.reviews > 0 && <a className="to-reviews" href="#reviews"><Stars n={p.stars} count={p.reviews} /></a>}
            <p className="lead">{p.description}</p>
            <p className="price"><Price p={p} />{!p.quote_only && config.gstin && <small>Includes {p.gst_rate}% GST</small>}</p>
            <Status v={p.availability}>{AVAIL[p.availability]}</Status>
            <div className="product-buy"><AddToCart p={p} big /><Save p={p} /></div>
            <ul className="promise">
              <li><Truck size={20} aria-hidden="true" /><span>{config.delivery_paise > 0 ? <>Delivery {inr(config.delivery_paise)}{config.free_delivery_over_paise > 0 && `, free from ${inr(config.free_delivery_over_paise)}`}</> : "Delivery shown at checkout"}{config.info.deliveredWithin && `. Arrives in ${config.info.deliveredWithin}`}</span></li>
              <li><Wallet size={20} aria-hidden="true" /><span>Pay by {waysToPay(config, p.price_paise).map(([, l], i) => (i ? l[0]!.toLowerCase() + l.slice(1) : l)).join(", ").replace("uPI", "UPI")}</span></li>
              <li><RotateCcw size={20} aria-hidden="true" /><span>Wrong or damaged part? <Link to="/policies/returns">See returns</Link></span></li>
              <li><Headset size={20} aria-hidden="true" /><span>Not sure it fits? <Link to={`/contact?about=${encodeURIComponent(`${p.name} (${p.sku})`)}`}>Ask before you buy</Link></span></li>
            </ul>
            <h2>Specifications</h2>
            <table className="spec"><tbody>{p.specs.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}<tr><th scope="row">SKU</th><td>{p.sku}</td></tr>{p.hsn && <tr><th scope="row">HSN code</th><td>{p.hsn}</td></tr>}</tbody></table>
          </div>
        </article>
        <section className="band" id="reviews"><h2>Customer reviews</h2>
          {reviews.data?.length ? <ul className="reviews">{reviews.data.map((v) => <li key={v.id}><Stars n={v.stars} />{v.body && <p>{v.body}</p>}<small>{v.name}, {day(v.created_at)}</small></li>)}</ul> : <p className="lead">No reviews yet. Anyone who has received this part can write the first one from their order page.</p>}</section>
        {others.length > 0 && <section className="band"><h2>More in {p.category.toLowerCase()}</h2><ul className="items">{others.map((x) => <Item key={x.id} p={x} />)}</ul></section>}
      </>}
    </State>
  );
}

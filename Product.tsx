import { Link, useParams } from "react-router";
import { useApi } from "../api.ts";
import { inr } from "../format.ts";
import { State, Status } from "../ui/kit.tsx";
import { Picture } from "../ui/Picture.tsx";
import { AddToCart, Item } from "./Item.tsx";
import { AVAIL, type ShopList, type ShopProduct } from "./types.ts";

export default function Product() {
  const { slug } = useParams(), r = useApi<ShopProduct>(`/shop/products/${slug}`), p = r.data?.slug === slug ? r.data : undefined;
  const more = useApi<ShopList>(p ? `/shop/products?category=${p.category_slug}` : null);
  return (
    <State {...r} has={!!p} retry={r.reload}>
      {p && <>
        <nav className="crumbs" aria-label="Breadcrumb"><Link to="/shop">All parts</Link><Link to={`/shop?category=${p.category_slug}`}>{p.category}</Link></nav>
        <article className="product">
          <div className="product-pic"><Picture {...p} turn /></div>
          <div>
            <h1>{p.name}</h1>
            <p className="lead">{p.description}</p>
            <p className="price">{p.quote_only ? "Price on request" : inr(p.price_paise)}{!p.quote_only && <small>Includes {p.gst_rate}% GST</small>}</p>
            <Status v={p.availability}>{AVAIL[p.availability]}</Status>
            <div className="product-buy"><AddToCart p={p} big /></div>
            <h2>Specifications</h2>
            <table className="spec"><tbody>{p.specs.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}<tr><th scope="row">SKU</th><td>{p.sku}</td></tr>{p.hsn && <tr><th scope="row">HSN code</th><td>{p.hsn}</td></tr>}</tbody></table>
          </div>
        </article>
        {(more.data?.items.length ?? 0) > 1 && <section className="band"><h2>More in {p.category.toLowerCase()}</h2><ul className="items">{more.data!.items.filter((x) => x.id !== p.id).slice(0, 4).map((x) => <Item key={x.id} p={x} />)}</ul></section>}
      </>}
    </State>
  );
}

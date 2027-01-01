import { Box, Headset, Truck, Wallet } from "lucide-react";
import { Link } from "react-router";
import { useApi } from "../api.ts";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { Empty, State } from "../ui/kit.tsx";
import { Mark } from "../ui/Mark.tsx";
import { Picture } from "../ui/Picture.tsx";
import { Magnetic } from "../ui/motion.tsx";
import { Ink, Steps } from "../ui/Scroll.tsx";
import { Banner } from "./Banner.tsx";
import { Item } from "./Item.tsx";
import { waysToPay } from "./PayPanel.tsx";
import type { Category, ShopList } from "./types.ts";

const ORDER = [
  ["Pick your parts", "Turn each 3D model round, check the measurements and add what you need."],
  ["Check out", "Give us an address and choose how to pay."],
  ["We confirm and pack", "Your order page shows each stage: confirmed, packed, then shipped."],
  ["It's delivered", "Print your invoice from the same page, or ask for help with one tap."],
] as const;

export function Home() {
  const parts = useApi<ShopList>("/shop/products?sort=best"), cats = useApi<Category[]>("/shop/categories"), { config } = useSession();
  const top = (parts.data?.items ?? []).slice(0, 8), ways = waysToPay(config, 0).map(([m]) => ({ upi: "UPI", razorpay: "card", bank_transfer: "bank transfer", cod: "cash on delivery" })[m]!);
  const face = (slug: string) => parts.data?.items.find((p) => p.category_slug === slug && (p.model || p.image_key));
  return (
    <>
      <Banner items={parts.data?.items ?? []} />
      <ul className="assure" aria-label="Why shop here">
        <li><Truck size={24} aria-hidden="true" /><div><strong>{config.free_delivery_over_paise > 0 ? `Free delivery from ${inr(config.free_delivery_over_paise)}` : "Delivery to your door"}</strong><span>{config.ship_to === "state" ? `Across ${config.state}` : "Across India"}</span></div></li>
        <li><Wallet size={24} aria-hidden="true" /><div><strong>Pay your way</strong><span>{ways.join(", ").replace(/^c/, "C").replace(/^b/, "B")}</span></div></li>
        <li><Box size={24} aria-hidden="true" /><div><strong>See it in 3D</strong><span>Turn parts round before you buy</span></div></li>
        <li><Headset size={24} aria-hidden="true" /><div><strong>Help from people</strong><span>Tickets for orders and repairs</span></div></li>
      </ul>
      {(cats.data?.length ?? 0) > 1 && <section className="band"><h2>Shop by category</h2><ul className="cats">{cats.data!.map((c) => { const p = face(c.slug); return <li key={c.slug}><Link to={`/shop?category=${c.slug}`}><div>{p ? <Picture {...p} still /> : <Mark size={72} />}</div><strong>{c.name}</strong><small>{c.products} {c.products === 1 ? "part" : "parts"}</small></Link></li>; })}</ul></section>}
      <section className="band">
        <div className="band-head"><h2>Popular parts</h2><Link className="link" to="/shop">See all parts</Link></div>
        <State {...parts} has={!!parts.data} retry={parts.reload}>{top.length ? <ul className="items items-home" data-n={top.length}>{top.map((p) => <Item key={p.id} p={p} />)}</ul> : <Empty action={<Link className="btn btn-main" to="/contact">Tell us what you need</Link>}>We're filling the shelves. Parts will be here soon.</Empty>}</State>
      </section>
      <section className="band"><h2>How an order works</h2><Steps steps={ORDER} /></section>
      {config.info.objective && <section className="band aim">
        <h2>Our objective</h2>
        <div><Ink key={config.info.objective} className="aim-text">{config.info.objective}</Ink><Link className="btn" to="/about">About Robofabrix</Link></div>
      </section>}
      <section className="stage stage-night">
        <div className="glass slab">
          <h2>Buying for a lab, class or company?</h2>
          <p>Send us your parts list. We'll reply with a quotation{config.gstin ? ", and your GST number goes on the invoice" : ""}.</p>
          <Magnetic><Link className="btn btn-main btn-big" to="/contact">Send a parts list</Link></Magnetic>
        </div>
      </section>
    </>
  );
}

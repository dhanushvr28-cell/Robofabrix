import { Link } from "react-router";
import { useApi } from "../api.ts";
import { inr } from "../format.ts";
import { useSession } from "../session.tsx";
import { State } from "../ui/kit.tsx";
import { Banner } from "./Banner.tsx";
import { Item } from "./Item.tsx";
import type { ShopList } from "./types.ts";

export function Home() {
  const parts = useApi<ShopList>("/shop/products"), { config } = useSession();
  return (
    <>
      <Banner items={parts.data?.items ?? []} />
      <section className="band">
        <div className="band-head"><h2>Parts</h2><Link className="link" to="/shop">See all parts</Link></div>
        <State {...parts} has={!!parts.data} retry={parts.reload}><ul className="items">{parts.data?.items.slice(0, 6).map((p) => <Item key={p.id} p={p} />)}</ul></State>
      </section>
      <section className="stage stage-night">
        <div className="glass slab">
          <h2>Buying for a lab, class or company?</h2>
          <p>Send us your parts list. We'll reply with a quotation, and your GST number goes on the invoice.</p>
          <Link className="btn btn-main btn-big" to="/contact">Send a parts list</Link>
          {config.free_delivery_over_paise > 0 && <p className="slab-note">Orders over {inr(config.free_delivery_over_paise)} are delivered free.</p>}
        </div>
      </section>
    </>
  );
}

import { Link } from "react-router";
import { useApi } from "../api.ts";
import { useSession } from "../session.tsx";
import { Empty, State } from "../ui/kit.tsx";
import { Item } from "./Item.tsx";
import type { ShopList } from "./types.ts";

export default function Saved() {
  const { saved } = useSession(), r = useApi<ShopList>(saved.length ? `/shop/products?ids=${saved.join(",")}` : null), list = saved.flatMap((id) => r.data?.items.find((p) => p.id === id) ?? []);
  return <div className="page"><h1>Saved parts</h1>{!saved.length ? <Empty action={<Link className="btn btn-main" to="/shop">Browse parts</Link>}>Press the heart on a part to keep it here.</Empty> : <State {...r} has={!!r.data} retry={r.reload}>{list.length ? <ul className="items items-four">{list.map((p) => <Item key={p.id} p={p} />)}</ul> : <Empty action={<Link className="btn btn-main" to="/shop">Browse parts</Link>}>The parts you saved are no longer sold online.</Empty>}</State>}</div>;
}

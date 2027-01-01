import { Link } from "react-router";
import { patch, useApi } from "../api.ts";
import { stamp } from "../format.ts";
import { Stars } from "../shop/Item.tsx";
import { Empty, State, useToast } from "../ui/kit.tsx";
import { Act, Head } from "./bits.tsx";

export default function Reviews() {
  const r = useApi<{ id: number; stars: number; body: string; hidden: boolean; created_at: string; name: string; product: string; slug: string }[]>("/admin/reviews"), toast = useToast();
  return <><Head title="Reviews" /><p className="lead">Only customers who received a part can review it. Hide a review if it's abusive or shares private details, not because it's critical.</p>
    <State {...r} has={!!r.data} retry={r.reload}>{r.data?.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Part</th><th>Rating</th><th>Review</th><th>By</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{r.data.map((v) => <tr key={v.id}><td><Link to={`/shop/${v.slug}`}>{v.product}</Link></td><td><Stars n={v.stars} /></td><td>{v.body || "No words"}{v.hidden && <small>Hidden from the shop</small>}</td><td>{v.name}<small>{stamp(v.created_at)}</small></td><td className="acts"><Act run={async () => { await patch(`/admin/reviews/${v.id}`, { hidden: !v.hidden }); toast(v.hidden ? "Review shown" : "Review hidden"); await r.reload(); }}>{v.hidden ? "Show" : "Hide"}</Act></td></tr>)}</tbody></table></div> : <Empty>No reviews yet.</Empty>}</State></>;
}

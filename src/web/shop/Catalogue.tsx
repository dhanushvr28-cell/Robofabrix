import { useSearchParams } from "react-router";
import { qs, useApi } from "../api.ts";
import { Check, Empty, Pager, State } from "../ui/kit.tsx";
import { Slide, TabMark, useDirection } from "../ui/motion.tsx";
import { Item } from "./Item.tsx";
import type { Category, ShopList } from "./types.ts";

export default function Catalogue() {
  const [sp, setSp] = useSearchParams(), at = (k: string) => sp.get(k) ?? "";
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); if (k !== "page") n.delete("page"); return n; });
  const cats = useApi<Category[]>("/shop/categories");
  const list = useApi<ShopList>(`/shop/products${qs({ search: at("search"), category: at("category"), sort: at("sort"), in_stock: at("in_stock"), page: at("page") })}`);
  const cat = cats.data?.find((c) => c.slug === at("category"));
  const dir = useDirection(list.data?.page ?? 1), all = !at("category");
  return (
    <div className="shop">
      <aside aria-label="Categories">
        <button className={at("category") ? "" : "on"} aria-pressed={!at("category")} onClick={() => set("category", "")}>{all && <TabMark id="cat" />}<span>All parts</span><em>{cats.data?.reduce((a, c) => a + c.products, 0)}</em></button>
        {cats.data?.map((c) => <button key={c.slug} className={at("category") === c.slug ? "on" : ""} aria-pressed={at("category") === c.slug} onClick={() => set("category", c.slug)}>{at("category") === c.slug && <TabMark id="cat" />}<span>{c.name}</span><em>{c.products}</em></button>)}
      </aside>
      <div>
        <h1>{at("search") ? `Results for “${at("search")}”` : (cat?.name ?? "All parts")}</h1>
        <div className="shop-bar">
          <span>{list.data ? `${list.data.total} ${list.data.total === 1 ? "part" : "parts"}` : ""}</span>
          {at("search") && <button className="link" onClick={() => set("search", "")}>Clear search</button>}
          <Check label="In stock only" checked={at("in_stock") === "1"} onChange={(v) => set("in_stock", v ? "1" : "")} />
          <select aria-label="Sort by" value={at("sort") || "name"} onChange={(e) => set("sort", e.target.value === "name" ? "" : e.target.value)}><option value="name">Name</option><option value="low">Price, low to high</option><option value="high">Price, high to low</option><option value="new">Newest</option><option value="best">Best selling</option></select>
        </div>
        <State {...list} has={!!list.data} retry={list.reload}>
          {list.data?.items.length ? <Slide id={list.data.page} dir={dir}><ul className="items">{list.data.items.map((p) => <Item key={p.id} p={p} />)}</ul></Slide> : <Empty action={<button className="btn" onClick={() => setSp({})}>Show all parts</button>}>No parts match. Try a shorter word or a different category.</Empty>}
          {list.data && <Pager {...list.data} onPage={(p) => { set("page", String(p)); window.scrollTo(0, 0); }} />}
        </State>
      </div>
    </div>
  );
}

import { Link } from "react-router";
import { useApi } from "../api.ts";
import { useSession } from "../session.tsx";
import { Mark } from "../ui/Mark.tsx";
import { Ink } from "../ui/Scroll.tsx";
import type { Category } from "./types.ts";

const WHO = [
  ["Makers and students", "Buy a single wheel or a whole kit. You don't need an account to browse or ask a question.", "/shop", "Shop parts"],
  ["Schools and colleges", "Send the list for your lab or class and get one quotation for all of it.", "/contact?channel=academic", "Ask for a class quote"],
  ["Companies", "Get a written quotation for your order, and an invoice you can print for your records.", "/contact?quote=cart", "Get a quote"],
] as const;

export default function About() {
  const { config } = useSession(), cats = useApi<Category[]>("/shop/categories");
  const facts = [["Name", config.company_name], ["Founded", config.info.founded], ["Address", config.address], ["GSTIN", config.gstin], ["Phone", config.phone], ["Email", config.email], ["Open", config.info.supportHours]].filter(([, v]) => v) as [string, string][];
  return (
    <div className="wide-page">
      <header className="about-top">
        <div><h1>We sell the parts that make a robot move</h1><p className="lead">Robofabrix is an online shop for robot chassis, wheels and BO gear motors, for people who build robots at home, in class and at work.</p></div>
        <Mark size={256} />
      </header>
      {config.info.story && <section className="duo"><h2>Our story</h2><div className="prose">{config.info.story.split(/\n+/).filter(Boolean).map((p) => <p key={p}>{p}</p>)}</div></section>}
      {config.info.objective && <section className="duo"><h2>Our objective</h2><Ink key={config.info.objective} className="aim-text">{config.info.objective}</Ink></section>}
      <section className="duo"><h2>How we sell</h2>
        <dl className="facts">
          <div><dt>See it before you buy it</dt><dd>Look at the 3D model or photo and the table of measurements on each part's page.</dd></div>
          <div><dt>One price</dt><dd>The price you see is the price you pay. Delivery is shown before you order.</dd></div>
          <div><dt>Replace one part</dt><dd>If a wheel or motor wears out, order that part instead of a new kit.</dd></div>
        </dl>
      </section>
      <section><h2>Who we sell to</h2><ul className="sellto">{WHO.map(([h, t, to, l]) => <li key={h}><h3>{h}</h3><p>{t}</p><Link className="link" to={to}>{l}</Link></li>)}</ul></section>
      {!!cats.data?.length && <section className="duo"><h2>What we stock</h2><ul className="stock">{cats.data.map((c) => <li key={c.slug}><Link to={`/shop?category=${c.slug}`}><span>{c.name}</span><small>{c.products} {c.products === 1 ? "part" : "parts"}</small></Link></li>)}</ul></section>}
      <section className="duo"><h2>Company details</h2><table className="spec"><tbody>{facts.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table></section>
    </div>
  );
}

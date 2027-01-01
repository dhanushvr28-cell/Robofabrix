import { ClipboardCheck, History, LayoutDashboard, LifeBuoy, LogOut, Menu, Package, Store, Wrench, X, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";
import { post, useApi } from "../api.ts";
import { num } from "../format.ts";
import { useSession } from "../session.tsx";
import { Head, Stats } from "../admin/bits.tsx";
import { TicketDesk, TicketPage } from "../admin/Support.tsx";
import { State } from "../ui/kit.tsx";
import { Loader, Mark } from "../ui/Mark.tsx";
import { ThemeButton } from "../ui/theme.tsx";
import { MyRequests, StockAndPrices } from "./Checks.tsx";
import { Orders } from "./Orders.tsx";
import "../admin.css";

const NAV: [to: string, label: string, icon: LucideIcon][] = [["/tech", "Today", LayoutDashboard], ["/tech/stock", "Stock and prices", ClipboardCheck], ["/tech/orders", "Pack and deliver", Package], ["/tech/tickets", "Customer tickets", LifeBuoy], ["/tech/repairs", "My repairs", Wrench], ["/tech/requests", "My requests", History]];

interface Sum { all: number; out: number; low: number; uncounted: number; unpriced: number; pack: number; ship: number; deliver: number; tickets: number; repairs: number; pending: number; rejected: number }
function Today() {
  const r = useApi<Sum>("/tech/summary"), { me } = useSession(), go = useNavigate(), s = r.data, to = (p: string) => () => void go(p);
  return <>
    <Head title={`Hello, ${me!.name.split(" ")[0]}`} />
    <State {...r} has={!!s} retry={r.reload}>{s && <>
      <section className="group"><h2>Stock and prices</h2><Stats items={[{ label: "Out of stock", value: <span className={s.out ? "bad" : ""}>{num(s.out)}</span>, onClick: to("/tech/stock?show=out") }, { label: "Running low", value: num(s.low), onClick: to("/tech/stock?show=low") }, { label: "To count", value: num(s.uncounted), note: "Not counted in 30 days", onClick: to("/tech/stock?show=uncounted") }, { label: "Prices to check", value: num(s.unpriced), note: "Not checked in 30 days", onClick: to("/tech/stock?show=unpriced") }]} /></section>
      <section className="group"><h2>Orders</h2><Stats items={[{ label: "To pack", value: num(s.pack), onClick: to("/tech/orders") }, { label: "To send", value: num(s.ship), onClick: to("/tech/orders?stage=packed") }, { label: "Out for delivery", value: num(s.deliver), onClick: to("/tech/orders?stage=shipped") }]} /></section>
      <section className="group"><h2>Customers</h2><Stats items={[{ label: "Tickets to take to an admin", value: num(s.tickets), onClick: to("/tech/tickets") }, { label: "My repairs", value: num(s.repairs), onClick: to("/tech/repairs") }, { label: "My requests waiting", value: num(s.pending), note: s.rejected ? `${s.rejected} turned down this week` : "For an admin to approve", onClick: to("/tech/requests") }]} /></section>
      <p className="panel note">Everything you record here is saved with your name and the time. Counts and prices change in the shop only after an admin approves them.</p>
    </>}</State>
  </>;
}

/** The technician's workspace. It opens for technicians, and for admins who want to see what technicians see. */
export default function Tech() {
  const { me, ready, refresh } = useSession(), loc = useLocation(), go = useNavigate(), [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); window.scrollTo(0, 0); document.title = "Technician | Robofabrix"; }, [loc.pathname]);
  if (!ready) return <Loader full />;
  if (!me) return <Navigate to="/technician" replace />;
  if (me.must_change_password) return <Navigate to="/password" replace />;
  if (me.role !== "technician" && me.role !== "admin") return <Navigate to={me.role === "customer" ? "/account" : "/admin"} replace />;
  return (
    <div className="ad">
      <aside className={menu ? "side open" : "side"}>
        <Link to="/tech" className="brand"><Mark /><span>Robofabrix</span></Link>
        <nav aria-label="Technician">{NAV.map(([to, l, Icon]) => <NavLink key={to} to={to} end>{({ isActive }) => <>{isActive && <motion.i layoutId="side" className="side-on" transition={{ duration: 0.18 }} />}<Icon size={18} aria-hidden="true" /><span>{l}</span></>}</NavLink>)}</nav>
        <div className="side-foot">{me.role === "admin" && <Link to="/admin"><LayoutDashboard size={18} aria-hidden="true" /><span>Admin panel</span></Link>}<Link to="/"><Store size={18} aria-hidden="true" /><span>View shop</span></Link><button onClick={async () => { await post("/auth/logout"); await refresh(); void go("/technician"); }}><LogOut size={18} aria-hidden="true" /><span>Sign out</span></button></div>
      </aside>
      {menu && <div className="scrim side-scrim" onClick={() => setMenu(false)} />}
      <div className="ad-main">
        <header className="ad-top no-print"><button className="icon menu-btn" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={22} /> : <Menu size={22} />}</button><strong className="push">Technician workspace</strong><ThemeButton /><Link to="/password" className="who" title="Change password"><strong>{me.name}</strong><small>{me.role === "admin" ? "Admin" : "Technician"}</small></Link></header>
        <main><Routes>
          <Route index element={<Today />} /><Route path="stock" element={<StockAndPrices />} /><Route path="orders" element={<Orders />} /><Route path="requests" element={<MyRequests />} />
          <Route path="tickets" element={<TicketDesk key="t" base="/tech/tickets" api="/tech/tickets" />} /><Route path="repairs" element={<TicketDesk key="r" base="/tech/tickets" api="/tech/tickets" repairs />} /><Route path="tickets/:id" element={<TicketPage base="/tech/tickets" api="/tech/tickets" />} />
          <Route path="*" element={<Navigate to="/tech" replace />} />
        </Routes></main>
      </div>
    </div>
  );
}

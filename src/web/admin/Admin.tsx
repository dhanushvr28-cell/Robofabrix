import { BarChart3, Bell, Box, Boxes, CheckCheck, ClipboardList, LifeBuoy, Star, Wrench, FileText, GraduationCap, History, LayoutDashboard, LogOut, Menu, MessageSquare, Scale, Search, Settings as Cog, Store, Trash2, Users, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";
import type { Module } from "../../shared/constants.ts";
import { post, useApi, useDebounced } from "../api.ts";
import { useSession } from "../session.tsx";
import { Loader, Mark } from "../ui/Mark.tsx";
import { ThemeButton } from "../ui/theme.tsx";
import { Dashboard } from "./Dashboard.tsx";
import "../admin.css";

const Inventory = lazy(() => import("./Inventory.tsx")), Enquiries = lazy(() => import("./Enquiries.tsx")), Bills = lazy(() => import("./Bills.tsx")), BillNew = lazy(() => import("./BillNew.tsx")), BillView = lazy(() => import("./BillView.tsx"));
const Pnl = lazy(() => import("./Pnl.tsx")), Tasks = lazy(() => import("./Tasks.tsx")), Reports = lazy(() => import("./Reports.tsx")), Team = lazy(() => import("./Team.tsx")), Settings = lazy(() => import("./Settings.tsx")), Activity = lazy(() => import("./Activity.tsx")), Banner = lazy(() => import("./Banner.tsx")), Approvals = lazy(() => import("./Approvals.tsx")), Reviews = lazy(() => import("./Reviews.tsx")), TicketDesk = lazy(() => import("./Support.tsx").then((m) => ({ default: m.TicketDesk }))), TicketPage = lazy(() => import("./Support.tsx").then((m) => ({ default: m.TicketPage })));

const NAV: [to: string, label: string, icon: LucideIcon, need: Module | "admin" | "any", sub?: boolean][] = [
  ["/admin", "Dashboard", LayoutDashboard, "any"], ["/admin/enquiries", "Enquiries", MessageSquare, "enquiries"], ["/admin/enquiries/ecommerce", "E-commerce", Store, "enquiries", true], ["/admin/enquiries/academic", "Academic", GraduationCap, "enquiries", true], ["/admin/dropped", "Dropped", Trash2, "enquiries", true],
  ["/admin/support", "Support tickets", LifeBuoy, "support"], ["/admin/bills", "Bills and orders", FileText, "bills"], ["/admin/pnl", "Profit and loss", Scale, "pnl"], ["/admin/tasks", "Tasks", ClipboardList, "tasks"], ["/admin/inventory", "Inventory", Boxes, "inventory"], ["/admin/approvals", "Approvals", CheckCheck, "admin"], ["/admin/reports", "Reports", BarChart3, "reports"],
  ["/admin/banner", "Banner", Box, "admin"], ["/admin/reviews", "Reviews", Star, "admin"], ["/admin/team", "Team and customers", Users, "admin"], ["/admin/settings", "Settings", Cog, "admin"], ["/admin/activity", "Activity log", History, "admin"],
];

interface Hit { id: number; title: string; sub: string; status?: string }
function GlobalSearch() {
  const [q, setQ] = useState(""), [open, setOpen] = useState(false), d = useDebounced(q.trim()), r = useApi<Record<"products" | "bills" | "enquiries" | "tasks", Hit[]>>(d.length > 1 ? `/admin/search?q=${encodeURIComponent(d)}` : null), box = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("pointerdown", f); return () => document.removeEventListener("pointerdown", f); }, []);
  const groups = [["products", "Products", (h: Hit) => `/admin/inventory?search=${encodeURIComponent(h.sub)}`], ["bills", "Bills", (h: Hit) => `/admin/bills/${h.id}`], ["enquiries", "Enquiries", (h: Hit) => `/admin/${h.status === "dropped" ? "dropped" : "enquiries"}?search=${encodeURIComponent(h.sub)}`], ["tasks", "Tasks", () => "/admin/tasks"]] as const;
  const none = r.data && groups.every(([k]) => !r.data![k].length);
  return (
    <div className="gsearch" ref={box} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <Search size={17} aria-hidden="true" /><input type="search" aria-label="Search products, bills, enquiries and tasks" placeholder="Search products, bills, enquiries, tasks" value={q} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} />
      {open && d.length > 1 && r.data && <div className="gsearch-out">{none ? <p>Nothing matches “{d}”.</p> : groups.map(([k, l, to]) => r.data![k].length > 0 && <div key={k}><h2>{l}</h2>{r.data![k].map((h) => <Link key={h.id} to={to(h)} onClick={() => { setOpen(false); setQ(""); }}>{h.title}<small>{h.sub}</small></Link>)}</div>)}</div>}
    </div>
  );
}

function Notices() {
  const loc = useLocation(), r = useApi<{ text: string; to: string; tone: string }[]>("/admin/notifications"), [open, setOpen] = useState(false), n = r.data?.length ?? 0, { reload } = r;
  useEffect(() => { setOpen(false); void reload(); }, [loc.pathname, reload]);
  return (
    <div className="notices" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <button className="icon" aria-label={`Notifications, ${n}`} aria-expanded={open} onClick={() => setOpen(!open)}><Bell size={20} />{n > 0 && <b>{n}</b>}</button>
      <AnimatePresence>{open && <motion.div className="notices-out" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}><h2>Needs attention</h2>{n ? r.data!.map((x) => <Link key={x.to} to={x.to} className={x.tone} onClick={() => setOpen(false)}>{x.text}</Link>) : <p>You're all caught up.</p>}</motion.div>}</AnimatePresence>
    </div>
  );
}

export default function Admin() {
  const { me, ready, can, refresh } = useSession(), loc = useLocation(), go = useNavigate(), [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); window.scrollTo(0, 0); }, [loc.pathname]);
  if (!ready) return <Loader full />;
  if (!me) return <Navigate to="/staff" replace />;
  if (me.role === "customer") return <Navigate to="/account" replace />;
  if (me.role === "technician") return <Navigate to="/tech" replace />;
  if (me.must_change_password) return <Navigate to="/password" replace />;
  const ok = (n: Module | "admin" | "any") => n === "any" || (n === "admin" ? me.role === "admin" : can(n));
  const page = (need: Module | "admin", el: React.ReactNode) => (ok(need) ? el : <div className="empty"><p>You don't have access to this page. Ask your admin to turn it on.</p></div>);
  return (
    <div className="ad">
      <aside className={menu ? "side open" : "side"}>
        <Link to="/admin" className="brand"><Mark /><span>Robofabrix</span></Link>
        <nav aria-label="Admin">{NAV.filter((n) => ok(n[3])).map(([to, l, Icon, , sub]) => <NavLink key={to} to={to} end={to !== "/admin/support"} className={sub ? "sub" : ""}>{({ isActive }) => <>{isActive && <motion.i layoutId="side" className="side-on" transition={{ duration: 0.18 }} />}<Icon size={18} aria-hidden="true" /><span>{l}</span></>}</NavLink>)}</nav>
        <div className="side-foot">{me.role === "admin" && <Link to="/tech"><Wrench size={18} aria-hidden="true" /><span>Technician view</span></Link>}<Link to="/"><Store size={18} aria-hidden="true" /><span>View shop</span></Link><button onClick={async () => { await post("/auth/logout"); await refresh(); void go("/staff"); }}><LogOut size={18} aria-hidden="true" /><span>Sign out</span></button></div>
      </aside>
      {menu && <div className="scrim side-scrim" onClick={() => setMenu(false)} />}
      <div className="ad-main">
        <header className="ad-top no-print"><button className="icon menu-btn" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={22} /> : <Menu size={22} />}</button><GlobalSearch /><Notices /><ThemeButton /><Link to="/password" className="who" title="Change password"><strong>{me.name}</strong><small>{me.role === "admin" ? "Admin" : "Employee"}</small></Link></header>
        <main>
          <Suspense fallback={<Loader full />}>
            <Routes>
              <Route index element={<Dashboard />} />
              <Route path="enquiries" element={page("enquiries", <Enquiries key="all" />)} /><Route path="enquiries/ecommerce" element={page("enquiries", <Enquiries key="ec" channel="ecommerce" />)} /><Route path="enquiries/academic" element={page("enquiries", <Enquiries key="ac" channel="academic" />)} /><Route path="dropped" element={page("enquiries", <Enquiries key="dr" dropped />)} />
              <Route path="bills" element={page("bills", <Bills />)} /><Route path="bills/new" element={page("bills", <BillNew />)} /><Route path="bills/:id" element={page("bills", <BillView />)} />
              <Route path="pnl" element={page("pnl", <Pnl />)} /><Route path="tasks" element={page("tasks", <Tasks />)} /><Route path="inventory" element={page("inventory", <Inventory />)} /><Route path="reports" element={page("reports", <Reports />)} />
              <Route path="support" element={page("support", <TicketDesk />)} /><Route path="support/:id" element={page("support", <TicketPage />)} /><Route path="approvals" element={page("admin", <Approvals />)} /><Route path="reviews" element={page("admin", <Reviews />)} />
              <Route path="banner" element={page("admin", <Banner />)} /><Route path="team" element={page("admin", <Team />)} /><Route path="settings" element={page("admin", <Settings />)} /><Route path="activity" element={page("admin", <Activity />)} />
              <Route path="*" element={<Navigate to="/admin" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}

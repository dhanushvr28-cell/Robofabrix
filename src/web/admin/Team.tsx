import { useState } from "react";
import { MODULE_LABEL, MODULES, type Module } from "../../shared/constants.ts";
import { patch, post, useApi, useDebounced } from "../api.ts";
import { day, num, stamp } from "../format.ts";
import { Check, Confirm, Dialog, Empty, Form, Input, State, Status, useToast } from "../ui/kit.tsx";
import { Head } from "./bits.tsx";

interface S { id: number; name: string; email: string; phone: string | null; role: string; permissions: Module[]; active: boolean; last_seen: string | null }

const Password = ({ who, password, onClose }: { who: string; password: string; onClose: () => void }) => {
  const toast = useToast();
  return <Dialog title="Temporary password" onClose={onClose}><p className="lead">Give this to {who} privately. It's shown only once, and they must change it when they sign in.</p><p className="secret">{password}</p><div className="actions"><button className="btn btn-main" onClick={() => void navigator.clipboard.writeText(password).then(() => toast("Password copied"), () => toast("Couldn't copy. Select the password and copy it."))}>Copy password</button><button className="btn" onClick={onClose}>Done</button></div></Dialog>;
};

function StaffDialog({ s, technician, onClose, onDone, onPassword }: { s?: S; technician?: boolean; onClose: () => void; onDone: () => void; onPassword: (w: string, p: string) => void }) {
  const [f, setF] = useState({ name: s?.name ?? "", email: s?.email ?? "", phone: s?.phone ?? "" }), [perms, setPerms] = useState<Module[]>(s?.permissions ?? ["tasks"]), toast = useToast(), tech = s ? s.role === "technician" : !!technician, set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  return (
    <Dialog title={s ? `Edit ${s.name}` : technician ? "Add a technician" : "Add an employee"} onClose={onClose}><Form action={s ? "Save changes" : technician ? "Add technician" : "Add employee"} onCancel={onClose} onSubmit={async () => {
      if (s) { await patch(`/admin/staff/${s.id}`, { name: f.name, email: f.email, phone: f.phone, ...(tech ? {} : { permissions: perms }) }); toast(`${f.name} saved`); onClose(); }
      else { const r = await post<{ password: string }>("/admin/staff", { ...f, role: tech ? "technician" : "employee", permissions: tech ? [] : perms }); onClose(); onPassword(f.name, r.password); }
      onDone();
    }}><Input label="Full name" value={f.name} onChange={set("name")} required /><Input label="Phone" value={f.phone} onChange={set("phone")} type="tel" /><Input label="Email they'll sign in with" value={f.email} onChange={set("email")} required type="email" wide hint="It must be their real address. Their codes are sent there." />
      {tech ? <p className="wide note">Technicians check stock and market prices, pack and deliver orders, watch tickets and do approved repairs. They sign in at /technician.</p> : <fieldset className="wide perms"><legend>What can they open?</legend>{MODULES.map((m) => <Check key={m} label={MODULE_LABEL[m]} checked={perms.includes(m)} onChange={(v) => setPerms((p) => (v ? [...p, m] : p.filter((x) => x !== m)))} />)}</fieldset>}</Form></Dialog>
  );
}

export default function Team() {
  const r = useApi<S[]>("/admin/staff"), [tab, setTab] = useState<"staff" | "customers">("staff"), [q, setQ] = useState(""), d = useDebounced(q), cust = useApi<{ id: number; name: string; email: string; phone: string | null; city: string | null; created_at: string; orders: number }[]>(tab === "customers" ? `/admin/customers?search=${encodeURIComponent(d)}` : null), toast = useToast();
  const [edit, setEdit] = useState<S | "technician" | "employee" | null>(null), [pw, setPw] = useState<{ who: string; password: string } | null>(null), [reset, setReset] = useState<{ id: number; name: string } | null>(null), [off, setOff] = useState<S | null>(null);
  return (
    <>
      <Head title="Team and customers"><button className="btn" onClick={() => setEdit("employee")}>Add employee</button><button className="btn btn-main" onClick={() => setEdit("technician")}>Add technician</button></Head>
      <div className="tabs" role="tablist"><button role="tab" aria-selected={tab === "staff"} onClick={() => setTab("staff")}>Team</button><button role="tab" aria-selected={tab === "customers"} onClick={() => setTab("customers")}>Customers</button></div>
      {tab === "staff" ? <State {...r} has={!!r.data} retry={r.reload}><div className="table-wrap"><table className="table"><thead><tr><th>Name</th><th>Role</th><th>Can open</th><th>Last active</th><th>Login</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{r.data?.map((s) => <tr key={s.id}><td>{s.name}<small>{s.email}</small></td><td>{{ admin: "Admin", technician: "Technician", employee: "Employee" }[s.role]}</td><td>{s.role === "admin" ? "Everything" : s.role === "technician" ? "Technician workspace" : s.permissions.map((p) => MODULE_LABEL[p]).join(", ") || "Nothing yet"}</td><td>{s.last_seen ? stamp(s.last_seen) : "Not signed in"}</td><td><Status v={s.active ? "in" : "out"}>{s.active ? "On" : "Off"}</Status></td><td className="acts">{s.role !== "admin" && <><button className="btn" onClick={() => setEdit(s)}>Edit</button><button className="btn" onClick={() => setReset(s)}>Reset password</button><button className="btn" onClick={() => (s.active ? setOff(s) : void patch(`/admin/staff/${s.id}`, { active: true }).then(() => { toast(`${s.name} can sign in again`); void r.reload(); }, (e: Error) => toast(e.message)))}>{s.active ? "Turn off" : "Turn on"}</button></>}</td></tr>)}</tbody></table></div></State>
        : <><div className="filters"><input type="search" aria-label="Search customers" placeholder="Name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} /></div><State {...cust} has={!!cust.data} retry={cust.reload}>{cust.data?.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Customer</th><th>Phone</th><th>City</th><th className="n">Orders</th><th>Joined</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{cust.data.map((c) => <tr key={c.id}><td>{c.name}<small>{c.email}</small></td><td>{c.phone}</td><td>{c.city}</td><td className="n">{num(c.orders)}</td><td>{day(c.created_at)}</td><td className="acts"><button className="btn" onClick={() => setReset(c)}>Reset password</button></td></tr>)}</tbody></table></div> : <Empty>No customers match.</Empty>}</State></>}
      {edit && <StaffDialog s={typeof edit === "string" ? undefined : edit} technician={edit === "technician"} onClose={() => setEdit(null)} onDone={() => void r.reload()} onPassword={(who, password) => setPw({ who, password })} />}
      {pw && <Password {...pw} onClose={() => setPw(null)} />}
      {reset && <Confirm title={`Reset ${reset.name}'s password?`} text="They're signed out everywhere and need the new temporary password to get back in." action="Reset password" onClose={() => setReset(null)} onYes={async () => { const x = await post<{ password: string }>(`/admin/staff/${reset.id}/reset-password`); setPw({ who: reset.name, password: x.password }); }} />}
      {off && <Confirm title={`Turn off ${off.name}'s login?`} text="They're signed out now and can't sign in until you turn it back on. Their work stays." action="Turn off login" onClose={() => setOff(null)} onYes={async () => { await patch(`/admin/staff/${off.id}`, { active: false }); toast(`${off.name}'s login is off`); await r.reload(); }} />}
    </>
  );
}

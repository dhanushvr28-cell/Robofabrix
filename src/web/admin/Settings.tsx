import { useEffect, useState } from "react";
import { patch } from "../api.ts";
import { toPaise, toRupees } from "../format.ts";
import { useSession } from "../session.tsx";
import { Area, Form, Input, useToast } from "../ui/kit.tsx";
import { Head } from "./bits.tsx";

export default function Settings() {
  const { config, reloadConfig } = useSession(), toast = useToast(), load = () => ({ company_name: config.company_name, email: config.email, phone: config.phone, address: config.address, gstin: config.gstin, delivery: toRupees(config.delivery_paise), free: toRupees(config.free_delivery_over_paise) }), [f, setF] = useState(load), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  useEffect(() => setF(load()), [config]);
  return (
    <>
      <Head title="Settings" />
      <p className="lead">These details appear on bills, the contact page and the website footer.</p>
      <Form action="Save settings" onSubmit={async () => { const { delivery, free, ...rest } = f; await patch("/admin/settings", { ...rest, delivery_paise: toPaise(delivery), free_delivery_over_paise: toPaise(free) }); reloadConfig(); toast("Settings saved"); }}>
        <Input label="Company name" value={f.company_name} onChange={set("company_name")} required /><Input label="Email" type="email" value={f.email} onChange={set("email")} required /><Input label="Phone" type="tel" value={f.phone} onChange={set("phone")} /><Input label="GSTIN" value={f.gstin} onChange={set("gstin")} maxLength={15} hint="Bills say “Tax invoice” once this is filled in" />
        <Area label="Address" value={f.address} onChange={set("address")} maxLength={400} /><Input label="Delivery charge (₹)" type="number" min={0} step="0.01" value={f.delivery} onChange={set("delivery")} required /><Input label="Free delivery from (₹)" type="number" min={0} step="0.01" value={f.free} onChange={set("free")} required />
      </Form>
    </>
  );
}

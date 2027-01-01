import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type { Company } from "../../shared/company.ts";
import { STATE_NAMES } from "../../shared/constants.ts";
import { patch, post, useApi } from "../api.ts";
import { toPaise, toRupees } from "../format.ts";
import { useSession } from "../session.tsx";
import { CopyButton } from "../ui/Copy.tsx";
import { Area, Check, Form, Input, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Qr } from "../ui/Qr.tsx";
import { Act, Head } from "./bits.tsx";

interface S { company_name: string; email: string; phone: string; address: string; state: string; gstin: string; ship_to: string; delivery_paise: number; free_delivery_over_paise: number; cod_on: boolean; cod_limit_paise: number; upi_on: boolean; upi_id: string; upi_name: string; bank_on: boolean; bank_holder: string; bank_name: string; bank_account: string; bank_ifsc: string; online_on: boolean; info: Company }
type Tab = { s: S; save: (d: object) => Promise<void> };
/** Holds a form's text fields, starting from what's saved. */
function useFields<T extends Record<string, string>>(start: T) { const [f, setF] = useState(start); return [f, (k: keyof T) => (v: string) => setF((o) => ({ ...o, [k]: v }))] as const; }
const states = STATE_NAMES.map((x) => [x, x] as const);

function CompanyTab({ s, save }: Tab) {
  const [f, set] = useFields({ company_name: s.company_name, email: s.email, phone: s.phone, address: s.address });
  return <><p className="lead">These appear on bills, the contact page and the website footer.</p><Form action="Save company details" onSubmit={() => save(f)}><Input label="Company name" value={f.company_name} onChange={set("company_name")} required /><Input label="Email" type="email" value={f.email} onChange={set("email")} required /><Input label="Phone" type="tel" value={f.phone} onChange={set("phone")} /><Area label="Address" value={f.address} onChange={set("address")} maxLength={400} /></Form></>;
}

function GstTab({ s, save }: Tab) {
  const [f, set] = useFields({ gstin: s.gstin, state: s.state });
  return <><div className="paynote">{s.gstin ? <><strong>GST is on.</strong> Prices include GST. New bills are tax invoices that show CGST and SGST, or IGST for another state.</> : <><strong>GST is off.</strong> The shop doesn't mention or charge GST, and new bills are plain invoices. Enter your GSTIN below when you get it. Everything switches over by itself, and your older bills stay as they were.</>}</div>
    <Form action="Save GST details" onSubmit={() => save(f)}><Input label="GSTIN" value={f.gstin} onChange={set("gstin")} maxLength={15} hint="Leave empty until you're registered" /><Select label="Your state" value={f.state} onChange={set("state")} options={states} /></Form>
    <p className="note">When GST switches on, your selling prices stay the same and count as GST included. Check each product's GST rate and HSN code under Inventory first. GST rules can require registration before you sell goods to other states, so ask a tax adviser.</p></>;
}

function DeliveryTab({ s, save }: Tab) {
  const [f, set] = useFields({ ship_to: s.ship_to, delivery: toRupees(s.delivery_paise), free: toRupees(s.free_delivery_over_paise), dispatchWithin: s.info.dispatchWithin, deliveredWithin: s.info.deliveredWithin, returnWithin: s.info.returnWithin, refundWithin: s.info.refundWithin, repairNote: s.info.repairNote });
  return <Form action="Save delivery settings" onSubmit={() => { const { ship_to, delivery, free, ...info } = f; return save({ ship_to, delivery_paise: toPaise(delivery), free_delivery_over_paise: toPaise(free), info }); }}>
    <Select label="Deliver to" value={f.ship_to} onChange={set("ship_to")} options={[["all", "All of India"], ["state", `Only ${s.state}`]]} hint="Your state is set under GST" /><Input label="Delivery charge (₹)" type="number" min={0} step="0.01" value={f.delivery} onChange={set("delivery")} required /><Input label="Free delivery from (₹)" type="number" min={0} step="0.01" value={f.free} onChange={set("free")} required hint="0 makes delivery free for everyone" />
    <Input label="You send orders within" value={f.dispatchWithin} onChange={set("dispatchWithin")} placeholder="2 working days" maxLength={120} /><Input label="Parcels arrive in" value={f.deliveredWithin} onChange={set("deliveredWithin")} placeholder="3 to 7 days" maxLength={120} /><Input label="Report a wrong or damaged part within" value={f.returnWithin} onChange={set("returnWithin")} placeholder="7 days" maxLength={120} /><Input label="Refunds are sent within" value={f.refundWithin} onChange={set("refundWithin")} placeholder="7 working days" maxLength={120} />
    <Area label="Repairs" value={f.repairNote} onChange={set("repairNote")} maxLength={600} hint="What you repair, and what it costs. Shown on the support and returns pages." />
  </Form>;
}

interface Keys { keys: Record<"razorpay_key_id" | "razorpay_key_secret" | "razorpay_webhook_secret" | "gmail_address" | "gmail_app_password" | "resend_api_key" | "mail_from", { hint: string }>; webhook: string; can_save: boolean }
/** One saved key. It can be replaced or removed, but never read back. */
function KeyField({ name, label, k, value, onChange, secret, hint }: { name: string; label: string; k: { hint: string }; value: string; onChange: (v: string) => void; secret?: boolean; hint?: string }) {
  return <Input name={name} label={label} value={value} onChange={onChange} type={secret ? "password" : "text"} autoComplete="off" placeholder={k.hint ? `Saved: ${k.hint}` : "Not filled in"} hint={k.hint ? "Leave empty to keep the saved one" : hint} />;
}
function useKeys() {
  const r = useApi<Keys>("/admin/integrations"), toast = useToast(), { reloadConfig } = useSession();
  const send = async (d: Record<string, string>, msg: string) => { const data = Object.fromEntries(Object.entries(d).filter(([, v]) => v.trim())); if (!Object.keys(data).length) throw new Error("Nothing to save. Type a new value first."); await patch("/admin/integrations", data); toast(msg); reloadConfig(); await r.reload(); };
  const clear = async (names: string[]) => { await patch("/admin/integrations", Object.fromEntries(names.map((n) => [n, ""]))); toast("Removed"); reloadConfig(); await r.reload(); };
  const test = async (what: string) => toast((await post<{ message: string }>("/admin/integrations/test", { what })).message);
  return { r, send, clear, test };
}

function PaymentsTab({ s, save }: Tab) {
  const [upi, setUpi] = useFields({ upi_id: s.upi_id, upi_name: s.upi_name }), [bank, setBank] = useFields({ bank_holder: s.bank_holder, bank_name: s.bank_name, bank_account: s.bank_account, bank_ifsc: s.bank_ifsc }), [cod, setCod] = useFields({ limit: toRupees(s.cod_limit_paise) }), [on, setOn] = useState({ cod: s.cod_on, upi: s.upi_on, bank: s.bank_on, online: s.online_on });
  const { r, send, clear, test } = useKeys(), blank = { razorpay_key_id: "", razorpay_key_secret: "", razorpay_webhook_secret: "" }, [rp, setRp] = useState(blank), set = (k: keyof typeof blank) => (v: string) => setRp((o) => ({ ...o, [k]: v })), k = r.data, ready = !!k?.keys.razorpay_key_id.hint && !!k.keys.razorpay_key_secret.hint;
  return <>
    <p className="lead">Cash on delivery, UPI and bank transfer work without a GSTIN. UPI and bank payments go straight to your account.</p>
    <section className="panel"><div className="panel-head"><h2>Cash on delivery</h2><Status v={on.cod ? "in" : ""}>{on.cod ? "On" : "Off"}</Status></div><Form action="Save" onSubmit={() => save({ cod_on: on.cod, cod_limit_paise: toPaise(cod.limit) })}><Check label="Offer cash on delivery" checked={on.cod} onChange={(v) => setOn({ ...on, cod: v })} /><Input label="Largest order (₹)" type="number" min={0} step="0.01" value={cod.limit} onChange={setCod("limit")} required hint="0 means no limit" /></Form></section>
    <section className="panel"><div className="panel-head"><h2>UPI</h2><Status v={!on.upi ? "" : s.upi_id ? "in" : "low"}>{!on.upi ? "Off" : s.upi_id ? "On" : "Add your UPI ID"}</Status></div><div className="split"><Form action="Save" onSubmit={() => save({ ...upi, upi_on: on.upi })}><Check label="Offer UPI" checked={on.upi} onChange={(v) => setOn({ ...on, upi: v })} /><Input label="UPI ID" value={upi.upi_id} onChange={setUpi("upi_id")} placeholder="name@bank" autoComplete="off" /><Input label="Name shown to the payer" value={upi.upi_name} onChange={setUpi("upi_name")} maxLength={120} /></Form>{s.upi_id ? <div className="qr-try"><Qr text={`upi://pay?pa=${encodeURIComponent(s.upi_id)}&pn=${encodeURIComponent(s.upi_name || s.company_name)}&am=1.00&cu=INR&tn=Test`} label="Test QR code for one rupee" /><p className="note">Scan this with your own phone and check that it shows your name. It asks for ₹1.</p></div> : <p className="note">Until you add your UPI ID, customers who choose UPI are told you'll send payment details yourself.</p>}</div></section>
    <section className="panel"><div className="panel-head"><h2>Bank transfer</h2><Status v={!on.bank ? "" : s.bank_account ? "in" : "low"}>{!on.bank ? "Off" : s.bank_account ? "On" : "Add your bank account"}</Status></div><Form action="Save" onSubmit={() => { if (bank.bank_account && !bank.bank_ifsc) throw new Error("Enter the IFSC too."); return save({ ...bank, bank_on: on.bank }); }}><div className="wide"><Check label="Offer bank transfer" checked={on.bank} onChange={(v) => setOn({ ...on, bank: v })} /></div><Input label="Account holder" value={bank.bank_holder} onChange={setBank("bank_holder")} maxLength={120} autoComplete="off" /><Input label="Bank and branch" value={bank.bank_name} onChange={setBank("bank_name")} maxLength={120} autoComplete="off" /><Input label="Account number" value={bank.bank_account} onChange={setBank("bank_account")} inputMode="numeric" maxLength={20} autoComplete="off" /><Input label="IFSC" value={bank.bank_ifsc} onChange={setBank("bank_ifsc")} maxLength={11} autoComplete="off" /></Form><p className="note">Only a signed-in customer who chose bank transfer sees these, on their own unpaid order.</p></section>
    <section className="panel"><div className="panel-head"><h2>Razorpay: cards, net banking and wallets</h2><Status v={!ready ? "low" : on.online ? "in" : ""}>{!ready ? "Add your keys" : on.online ? "On" : "Off"}</Status></div>
      <ol className="howto"><li>Sign up at razorpay.com and finish the identity check. If you have no GSTIN yet, choose “I don't have a GSTIN”.</li><li>In Razorpay, open Account &amp; Settings, then API keys. Generate a key and paste both parts here.</li><li>In Razorpay, open Webhooks and add the address below. Choose the event <strong>payment.captured</strong>, make up a long secret, and enter the same secret here.</li></ol>
      {k && <dl className="copyrows"><div><dt>Webhook address</dt><dd>{k.webhook}<CopyButton text={k.webhook} what="webhook address" /></dd></div></dl>}
      {k && !k.can_save && <p className="form-error">Keys can't be saved yet, because SETTINGS_KEY isn't set where the site is hosted. The README explains how.</p>}
      <State {...r} has={!!k} retry={r.reload}>{k && <Form action="Save keys" onSubmit={async () => { await send(rp, "Keys saved"); setRp(blank); }} extra={ready ? <><Act run={() => test("razorpay")}>Test the connection</Act><Act className="link" run={() => clear(Object.keys(blank))}>Remove keys</Act></> : undefined}>
        <KeyField name="rzp-id" label="Key id" k={k.keys.razorpay_key_id} value={rp.razorpay_key_id} onChange={set("razorpay_key_id")} hint="Starts with rzp_live_ or rzp_test_" /><KeyField name="rzp-secret" label="Key secret" k={k.keys.razorpay_key_secret} value={rp.razorpay_key_secret} onChange={set("razorpay_key_secret")} secret /><KeyField name="rzp-hook" label="Webhook secret" k={k.keys.razorpay_webhook_secret} value={rp.razorpay_webhook_secret} onChange={set("razorpay_webhook_secret")} secret />
      </Form>}</State>
      <Check label="Offer online payment at checkout" checked={on.online} onChange={(v) => { setOn({ ...on, online: v }); void save({ online_on: v }).catch(() => setOn((o) => ({ ...o, online: !v }))); }} /><p className="note">Keys are stored encrypted and can't be read back here. Refunds for Razorpay payments are sent when you refund the bill.</p></section>
  </>;
}

function EmailTab() {
  const { r, send, clear, test } = useKeys(), blank = { gmail_address: "", gmail_app_password: "" }, blank2 = { resend_api_key: "", mail_from: "" }, [f, setF] = useState(blank), [x, setX] = useState(blank2), k = r.data, { config } = useSession();
  const on = !!k?.keys.gmail_address.hint && !!k.keys.gmail_app_password.hint, on2 = !!k?.keys.resend_api_key.hint && !!k.keys.mail_from.hint;
  return <>
    <div className="paynote">{on || on2 ? <><strong>Email is on.</strong> New customers confirm their address with a code, everyone needs a code to change a password, and “Forgot your password?” works on all three logins.</> : <><strong>Email is off.</strong> No codes or order emails are sent, and nobody can reset a forgotten password by themselves. Connect your Gmail below to switch it all on.</>}</div>
    <State {...r} has={!!k} retry={r.reload}>{k && <>
      <section className="panel"><div className="panel-head"><h2>Send from your Gmail</h2><Status v={on ? "in" : "low"}>{on ? "On" : "Not connected"}</Status></div>
        <ol className="howto"><li>Sign in to the Gmail account you want to send from, such as {config.email}.</li><li>Turn on 2-Step Verification in <a href="https://myaccount.google.com/signinoptions/two-step-verification" target="_blank" rel="noreferrer">your Google account</a>, if it isn't on.</li><li>Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">App passwords</a>, type the name Robofabrix and press Create. Google shows 16 letters.</li><li>Type the Gmail address and those 16 letters here. Your normal Gmail password won't work.</li></ol>
        {!k.can_save && <p className="form-error">Keys can't be saved yet, because SETTINGS_KEY isn't set where the site is hosted.</p>}
        <Form action="Connect Gmail" onSubmit={async () => { await send(f, "Gmail is connected"); setF(blank); }} extra={on ? <><Act run={() => test("mail")}>Send me a test</Act><Act className="link" run={() => clear(Object.keys(blank))}>Disconnect</Act></> : undefined}><KeyField name="gmail" label="Gmail address" k={k.keys.gmail_address} value={f.gmail_address} onChange={(v) => setF({ ...f, gmail_address: v })} /><KeyField name="gmail-app" label="App password" k={k.keys.gmail_app_password} value={f.gmail_app_password} onChange={(v) => setF({ ...f, gmail_app_password: v })} secret hint="16 letters from Google. Spaces are fine." /></Form>
        <p className="note">The app password is stored encrypted. Gmail limits how many emails an account can send in a day, so a busy shop should move to its own domain later.</p></section>
      <details className="panel"><summary>Use Resend with your own domain instead</summary><Form action="Save Resend" onSubmit={async () => { await send(x, "Email settings saved"); setX(blank2); }} extra={on2 ? <>{!on && <Act run={() => test("mail")}>Send me a test</Act>}<Act className="link" run={() => clear(Object.keys(blank2))}>Remove</Act></> : undefined}><KeyField name="resend" label="Resend API key" k={k.keys.resend_api_key} value={x.resend_api_key} onChange={(v) => setX({ ...x, resend_api_key: v })} secret hint="From resend.com. Starts with re_" /><KeyField name="from" label="Sender" k={k.keys.mail_from} value={x.mail_from} onChange={(v) => setX({ ...x, mail_from: v })} hint="Robofabrix <orders@yourdomain.in>. The domain must be verified in Resend." /></Form><p className="note">If Gmail is connected too, Gmail is used.</p></details>
    </>}</State></>;
}

function WebsiteTab({ s, save }: Tab) {
  const { dispatchWithin: _1, deliveredWithin: _2, returnWithin: _3, refundWithin: _4, repairNote: _5, ...own } = s.info, [f, set] = useFields({ ...own });
  return <><p className="lead">Anything you leave empty stays off the website.</p><Form action="Save website details" onSubmit={() => save({ info: f })}>
    <Input label="Notice at the top of every page" value={f.announcement} onChange={set("announcement")} maxLength={160} wide /><Area label="Our objective" value={f.objective} onChange={set("objective")} maxLength={400} /><Area label="Our story" value={f.story} onChange={set("story")} maxLength={4000} rows={5} hint="Shown on the About page. Start a new line for each paragraph." />
    <Input label="Year you started" value={f.founded} onChange={set("founded")} maxLength={120} /><Input label="Support hours" value={f.supportHours} onChange={set("supportHours")} placeholder="Monday to Saturday, 10 am to 6 pm" maxLength={120} /><Input label="WhatsApp number" value={f.whatsapp} onChange={set("whatsapp")} placeholder="919000000000" inputMode="numeric" hint="Country code first, digits only" />
    <h2 className="wide">Who handles complaints</h2><Input label="Name" value={f.grievanceName} onChange={set("grievanceName")} maxLength={120} hint="Indian rules for online shops ask for a named grievance officer" /><Input label="Email" type="email" value={f.grievanceEmail} onChange={set("grievanceEmail")} /><Input label="Phone" type="tel" value={f.grievancePhone} onChange={set("grievancePhone")} />
  </Form></>;
}

const TABS = [["company", "Company"], ["payments", "Payments"], ["gst", "GST"], ["delivery", "Delivery and returns"], ["website", "Website"], ["email", "Email"]] as const;
export default function Settings() {
  const [sp, setSp] = useSearchParams(), tab = sp.get("tab") ?? "company", r = useApi<S>("/admin/settings"), { reloadConfig } = useSession(), toast = useToast();
  const save = async (d: object) => { try { await patch("/admin/settings", d); } catch (e) { if ("online_on" in d) toast((e as Error).message); throw e; } toast("Settings saved"); reloadConfig(); await r.reload(); }, p = r.data && { s: r.data, save };
  useEffect(() => { document.title = "Settings | Robofabrix"; }, []);
  return <>
    <Head title="Settings" />
    <div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setSp(k === "company" ? {} : { tab: k })}>{l}</button>)}</div>
    <State {...r} has={!!p} retry={r.reload}>{p && <div className="group" key={tab}>{tab === "payments" ? <PaymentsTab {...p} /> : tab === "gst" ? <GstTab {...p} /> : tab === "delivery" ? <DeliveryTab {...p} /> : tab === "website" ? <WebsiteTab {...p} /> : tab === "email" ? <EmailTab /> : <CompanyTab {...p} />}</div>}</State>
  </>;
}

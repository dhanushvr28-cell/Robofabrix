import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import type { Role } from "../../shared/constants.ts";
import { post } from "../api.ts";
import { homeOf, useSession } from "../session.tsx";
import { CodeInput, Resend } from "../ui/Code.tsx";
import { Form, Input, useToast } from "../ui/kit.tsx";
import { Loader, Mark } from "../ui/Mark.tsx";
import { ThemeButton } from "../ui/theme.tsx";

type Mode = "login" | "signup" | "staff" | "technician" | "forgot" | "reset" | "change";
const COPY: Record<Mode, [title: string, text: string, action: string]> = {
  login: ["Sign in", "Track orders and check out faster.", "Sign in"],
  signup: ["Create your account", "Use your Gmail or any other email address.", "Create account"],
  staff: ["Admin sign in", "For the Robofabrix admin and office team.", "Sign in"],
  technician: ["Technician sign in", "Check stock and prices, pack orders and watch support tickets. Your admin creates your login.", "Sign in"],
  forgot: ["Forgot your password?", "Enter the email you sign in with. We'll send a 6-digit code to it.", "Send code"],
  reset: ["Choose a new password", "You'll be signed out on your other devices.", "Save password"],
  change: ["Change your password", "You'll be signed out on your other devices.", "Continue"],
};
const DOORS = [["login", "/login", "Customer"], ["technician", "/technician", "Technician"], ["staff", "/staff", "Admin"]] as const;
interface Sent { verify?: boolean; to?: string }

export default function Sign({ mode }: { mode: Mode }) {
  const { me, ready, refresh, config } = useSession(), go = useNavigate(), [sp] = useSearchParams(), toast = useToast();
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", current: "", code: "" }), [sent, setSent] = useState(""), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  // Only paths on this site are followed after sign-in.
  const raw = sp.get("next") ?? "", next = /^\/[a-z][\w/-]*$/i.test(raw) ? raw : "", q = next ? `?next=${encodeURIComponent(next)}` : "";
  const home = (role: Role) => (role === "customer" ? next || "/account" : homeOf(role));
  const entry = mode === "login" || mode === "staff" || mode === "technician", back = DOORS.find(([m]) => m === sp.get("from"))?.[1] ?? "/login";
  const [title, text, action] = COPY[mode];
  useEffect(() => { document.title = `${title} | Robofabrix`; }, [title]);
  if (!ready) return <Loader full />;
  if (mode === "change" && !me) return <Navigate to="/login" replace />;
  if (me && (entry || mode === "signup")) return <Navigate to={me.must_change_password ? "/password" : home(me.role)} replace />;

  const signup = (code?: string) => post<Sent>("/auth/signup", { name: f.name, email: f.email, phone: f.phone, password: f.password, code });
  const change = (code?: string) => post<Sent>("/auth/password", { current: f.current, password: f.password, code });
  /** Asks for a code. Used for the first one and for "send a new one". */
  const ask = async () => {
    const r: Sent = mode === "signup" ? await signup() : mode === "change" ? await change() : (await post("/auth/forgot", { email: f.email }), { verify: true, to: f.email });
    if (r.verify) { set("code")(""); setSent(mode === "signup" ? f.email : (r.to ?? f.email)); return true; }
    return false;
  };
  const finish = async () => { const u = await refresh(); toast(mode === "signup" ? "Your account is ready" : "Password changed"); void go(u ? home(u.role) : "/login"); };
  const submit = async () => {
    if (entry) { await post("/auth/login", { email: f.email, password: f.password }); await refresh(); return; }
    if (mode === "reset") { await post("/auth/reset", { token: window.location.hash.slice(1), password: f.password }); toast("Password saved. Sign in with it now."); void go("/login"); return; }
    if (!sent) { if (!(await ask())) await finish(); return; } // without an email account on the site there is no code to wait for
    if (mode === "forgot") { await post("/auth/reset", { email: f.email, code: f.code, password: f.password }); toast("Password saved. Sign in with it now."); void go(back); return; }
    await (mode === "signup" ? signup(f.code) : change(f.code)); await finish();
  };
  const fresh = <Input label={mode === "signup" ? "Password" : "New password"} value={f.password} onChange={set("password")} required wide type="password" minLength={10} hint="At least 10 characters" autoComplete="new-password" />;
  const off = mode === "forgot" && !config.password_reset;
  return (
    <main className="sign stage">
      <div className="glass sign-top"><Link to="/" className="brand"><Mark /><span>Robofabrix</span></Link><ThemeButton /></div>
      <div className="glass sign-in">
        {entry && <nav className="who-tabs" aria-label="Who is signing in">{DOORS.map(([m, to, l]) => <Link key={m} to={to} aria-current={m === mode ? "page" : undefined}>{l}</Link>)}</nav>}
        <h1>{sent ? "Check your email" : title}</h1>
        {off ? <><p className="lead">Codes by email aren't switched on yet.</p><p>Customers can write to <a href={`mailto:${config.email}`}>{config.email}</a>. Technicians can ask their admin for a new password.</p></> : sent ? <>
          <p className="lead">{mode === "forgot" ? <>If <strong>{sent}</strong> has an account, a 6-digit code is on its way.</> : <>We sent a 6-digit code to <strong>{sent}</strong>.</>} It works for 10 minutes. Look in your spam folder too.</p>
          <Form action={mode === "signup" ? "Confirm and create account" : mode === "change" ? "Confirm and change password" : "Save new password"} onSubmit={submit}><CodeInput value={f.code} onChange={set("code")} />{mode === "forgot" && fresh}</Form>
          <p className="resend"><Resend send={async () => { await ask(); }} /><button type="button" className="link" onClick={() => setSent("")}>{mode === "change" ? "Go back" : "Use another email"}</button></p>
          {mode === "change" && <p className="fine">Your current password keeps working until you enter the code.</p>}
        </> : <>
          {mode === "change" && me?.must_change_password ? <p className="lead">Your current password is temporary. Choose your own to continue.</p> : <p className="lead">{text}</p>}
          <Form action={action} onSubmit={submit}>
            {mode === "signup" && <><Input label="Full name" value={f.name} onChange={set("name")} required wide autoComplete="name" /><Input label="Phone (optional)" value={f.phone} onChange={set("phone")} wide type="tel" autoComplete="tel" /></>}
            {mode !== "reset" && mode !== "change" && <Input label="Email" value={f.email} onChange={set("email")} required wide type="email" autoComplete="username" />}
            {mode === "change" && <Input label="Current password" value={f.current} onChange={set("current")} required wide type="password" autoComplete="current-password" />}
            {entry && <Input label="Password" value={f.password} onChange={set("password")} required wide type="password" autoComplete="current-password" />}
            {(mode === "signup" || mode === "reset" || mode === "change") && fresh}
          </Form>
        </>}
        {entry && <p><Link to={`/forgot?from=${mode}`}>Forgot your password?</Link></p>}
        {mode === "login" && <p>New here? <Link to={`/signup${q}`}>Create an account</Link>.</p>}
        {mode === "signup" && !sent && <p>Already have an account? <Link to={`/login${q}`}>Sign in</Link>.</p>}
        {mode === "forgot" && <p><Link to={back}>Back to sign in</Link></p>}
      </div>
    </main>
  );
}

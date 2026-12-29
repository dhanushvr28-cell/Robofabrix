import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { post } from "../api.ts";
import { useSession } from "../session.tsx";
import { Form, Input, useToast } from "../ui/kit.tsx";
import { ThemeButton } from "../ui/theme.tsx";
import { Loader, Mark } from "../ui/Mark.tsx";

type Mode = "login" | "signup" | "staff" | "forgot" | "reset" | "change";
const COPY: Record<Mode, [title: string, text: string, action: string]> = {
  login: ["Sign in", "Track orders and check out faster.", "Sign in"],
  signup: ["Create your account", "Use your Gmail or any other email address.", "Create account"],
  staff: ["Staff sign in", "For the Robofabrix admin and employees. Your admin creates your login.", "Sign in"],
  forgot: ["Reset your password", "We'll email you a link that works for 30 minutes.", "Send link"],
  reset: ["Choose a new password", "You'll be signed out on your other devices.", "Save password"],
  change: ["Change your password", "You'll be signed out on your other devices.", "Save password"],
};

export default function Sign({ mode }: { mode: Mode }) {
  const { me, ready, refresh, config } = useSession(), go = useNavigate(), [sp] = useSearchParams(), toast = useToast();
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", current: "" }), [sent, setSent] = useState(false), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  // Only paths on this site are followed after sign-in.
  const raw = sp.get("next") ?? "", next = /^\/[a-z][\w/-]*$/i.test(raw) ? raw : "", q = next ? `?next=${encodeURIComponent(next)}` : "";
  const home = (role: string) => (role === "customer" ? next || "/account" : "/admin");
  const [title, text, action] = COPY[mode];
  if (!ready) return <Loader full />;
  if (mode === "change" && !me) return <Navigate to="/login" replace />;
  if (me && (mode === "login" || mode === "signup" || mode === "staff")) return <Navigate to={me.must_change_password ? "/password" : home(me.role)} replace />;
  const submit = async () => {
    if (mode === "login" || mode === "staff") { await post("/auth/login", { email: f.email, password: f.password }); await refresh(); }
    if (mode === "signup") { await post("/auth/signup", { name: f.name, email: f.email, phone: f.phone, password: f.password }); await refresh(); }
    if (mode === "forgot") { await post("/auth/forgot", { email: f.email }); setSent(true); }
    if (mode === "reset") { await post("/auth/reset", { token: window.location.hash.slice(1), password: f.password }); toast("Password saved. Sign in with it now."); void go("/login"); }
    if (mode === "change") { await post("/auth/password", { current: f.current, password: f.password }); const u = await refresh(); toast("Password saved"); void go(u ? home(u.role) : "/login"); }
  };
  const fresh = mode === "signup" || mode === "reset" || mode === "change";
  return (
    <main className="sign stage">
      <div className="glass sign-top"><Link to="/" className="brand"><Mark /><span>Robofabrix</span></Link><ThemeButton /></div>
      <div className="glass sign-in">
        <h1>{title}</h1>
        {mode === "change" && me?.must_change_password ? <p className="lead">Your current password is temporary. Choose your own to continue.</p> : <p className="lead">{text}</p>}
        {sent ? <p>If that email has an account, the link is on its way. Check your spam folder too.</p> : (
          <Form action={action} onSubmit={submit}>
            {mode === "signup" && <><Input label="Full name" value={f.name} onChange={set("name")} required wide autoComplete="name" /><Input label="Phone (optional)" value={f.phone} onChange={set("phone")} wide type="tel" autoComplete="tel" /></>}
            {mode !== "reset" && mode !== "change" && <Input label="Email" value={f.email} onChange={set("email")} required wide type="email" autoComplete="username" />}
            {mode === "change" && <Input label="Current password" value={f.current} onChange={set("current")} required wide type="password" autoComplete="current-password" />}
            {mode !== "forgot" && <Input label={fresh && mode !== "signup" ? "New password" : "Password"} value={f.password} onChange={set("password")} required wide type="password" minLength={fresh ? 10 : undefined} hint={fresh ? "At least 10 characters" : undefined} autoComplete={fresh ? "new-password" : "current-password"} />}
          </Form>
        )}
        {mode === "login" && <p>New here? <Link to={`/signup${q}`}>Create an account</Link>. {config.password_reset ? <Link to="/forgot">Forgot your password?</Link> : <>Forgot your password? Email <a href={`mailto:${config.email}`}>{config.email}</a>.</>}</p>}
        {mode === "signup" && <p>Already have an account? <Link to={`/login${q}`}>Sign in</Link>.</p>}
        {mode === "staff" && <p>Shopping instead? <Link to="/login">Customer sign in</Link>.</p>}
      </div>
    </main>
  );
}

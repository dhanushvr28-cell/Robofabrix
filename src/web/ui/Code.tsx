import { useEffect, useState } from "react";
import { Input, useToast } from "./kit.tsx";

/** One box for a 6-digit code. Phones offer to fill it in from the message. */
export const CodeInput = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <Input label="6-digit code" className="code" value={value} onChange={(v) => onChange(v.replace(/\D/g, "").slice(0, 6))} required wide inputMode="numeric" pattern="\d{6}" title="6 digits" autoComplete="one-time-code" autoFocus />;

/** Sends another code, at most once a minute. */
export function Resend({ send }: { send: () => Promise<void> }) {
  const [left, setLeft] = useState(60), toast = useToast();
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); }, [left]);
  return <button type="button" className="link" disabled={left > 0} onClick={() => { setLeft(60); send().then(() => toast("New code sent. Only the newest one works."), (e: Error) => toast(e.message)); }}>{left > 0 ? `Send a new code in ${left} s` : "Send a new code"}</button>;
}

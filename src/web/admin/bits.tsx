import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { inr, num } from "../format.ts";
import { useToast } from "../ui/kit.tsx";

export const Head = ({ title, children }: { title: string; children?: ReactNode }) => <div className="ad-head"><h1>{title}</h1><div className="actions">{children}</div></div>;

export interface Stat { label: string; value: ReactNode; note?: ReactNode; onClick?: () => void; on?: boolean; main?: boolean }
export const Stats = ({ items }: { items: Stat[] }) => (
  <dl className="stats">{items.map((s) => {
    const inner = <><dt>{s.label}</dt><dd>{s.value}</dd>{s.note && <dd className="note">{s.note}</dd>}</>, cls = `${s.main ? "main" : ""} ${s.on ? "on" : ""}`;
    return s.onClick ? <div key={s.label} className={`${cls} tap`} role="button" tabIndex={0} aria-pressed={!!s.on} onClick={s.onClick} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); s.onClick!(); } }}>{inner}</div> : <div key={s.label} className={cls}>{inner}</div>;
  })}</dl>
);

/** Runs an action, shows its error as a message, and stops double clicks. */
export function Act({ run, children, className = "btn", label }: { run: () => Promise<unknown>; children: ReactNode; className?: string; label?: string }) {
  const [busy, setBusy] = useState(false), toast = useToast();
  return <button type="button" className={className} aria-label={label} disabled={busy} onClick={async () => { setBusy(true); try { await run(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } }}>{children}</button>;
}

/** Ranked bars: one hue, value at the tip. */
export function Bars({ rows, unit }: { rows: { name: string; value: number; extra?: string }[]; unit: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1), sum = rows.reduce((a, r) => a + r.value, 0);
  return (
    <ul className="bars">{rows.map((r) => (
      <li key={r.name} tabIndex={0}><span className="bar-name">{r.name}</span><span className="bar-track"><motion.i initial={{ width: 0 }} animate={{ width: `${(r.value / max) * 100}%` }} transition={{ duration: 0.45, ease: "easeOut" }} /><b>{num(r.value)}</b></span>
        <span className="tip" role="tooltip"><strong>{num(r.value)} {unit}</strong>{Math.round((r.value / sum) * 1000) / 10}% of the total{r.extra && <><br />{r.extra}</>}</span></li>
    ))}</ul>
  );
}

const compact = (p: number) => { const r = p / 100; return r >= 1e7 ? `₹${+(r / 1e7).toFixed(1)} Cr` : r >= 1e5 ? `₹${+(r / 1e5).toFixed(1)} L` : r >= 1e3 ? `₹${+(r / 1e3).toFixed(1)}K` : `₹${r}`; };
function nice(max: number) { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= max)!; }

/** Sales by day, or by month when the range is long. */
export function Columns({ rows }: { rows: { key: string; label: string; value: number }[] }) {
  const top = nice(Math.max(...rows.map((r) => r.value))), step = Math.ceil(rows.length / 5);
  return (
    <div className="cols">
      <div className="cols-y" aria-hidden="true"><span>{compact(top)}</span><span>{compact(top / 2)}</span><span>0</span></div>
      <ul>{rows.map((r, i) => (
        <li key={r.key} tabIndex={0} aria-label={`${r.label}: ${inr(r.value)}`}><motion.i initial={{ height: 0 }} animate={{ height: `${(r.value / top) * 100}%` }} transition={{ duration: 0.4, ease: "easeOut" }} />{i % step === 0 && <em>{r.label}</em>}
          <span className="tip" role="tooltip"><strong>{inr(r.value)}</strong>{r.label}</span></li>
      ))}</ul>
    </div>
  );
}

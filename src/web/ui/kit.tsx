import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useContext, useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { PERIODS, periodRange, type Period } from "../format.ts";
import { Loader } from "./Mark.tsx";

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: (id: string) => ReactNode; wide?: boolean }) {
  const id = useId();
  return <div className={wide ? "field wide" : "field"}><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>;
}
type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & { label: string; hint?: string; wide?: boolean; onChange: (v: string) => void };
export const Input = ({ label, hint, wide, onChange, ...p }: InputProps) => <Field label={label} hint={hint} wide={wide}>{(id) => <input id={id} {...p} onChange={(e) => onChange(e.target.value)} />}</Field>;
export const Area = ({ label, hint, value, onChange, rows = 3, required, maxLength }: { label: string; hint?: string; value: string; onChange: (v: string) => void; rows?: number; required?: boolean; maxLength?: number }) =>
  <Field label={label} hint={hint} wide>{(id) => <textarea id={id} rows={rows} value={value} required={required} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />}</Field>;
export const Select = ({ label, value, onChange, options, hint }: { label: string; value: string; onChange: (v: string) => void; options: readonly (readonly [string, string])[]; hint?: string }) =>
  <Field label={label} hint={hint}>{(id) => <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>;
export const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) =>
  <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>;

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={wide ? "dialog dialog-wide" : "dialog"} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <motion.div className="dialog-in" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.16 }}>
        <header><h2 id={id}>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}><X size={20} /></button></header>
        {children}
      </motion.div>
    </dialog>
  );
}

/** A form that shows its own error and disables its button while saving. */
export function Form({ onSubmit, action, children, onCancel, danger, extra }: { onSubmit: () => Promise<void>; action: string; children?: ReactNode; onCancel?: () => void; danger?: boolean; extra?: ReactNode }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault(); e.stopPropagation(); setBusy(true); setError("");
    try { await onSubmit(); } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit}>
      <div className="fields">{children}</div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button className={danger ? "btn btn-danger" : "btn btn-main"} disabled={busy}>{busy ? "Working…" : action}</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
        {extra}
      </div>
    </form>
  );
}
export const Confirm = ({ title, text, action, onYes, onClose }: { title: string; text: string; action: string; onYes: () => Promise<void>; onClose: () => void }) =>
  <Dialog title={title} onClose={onClose}><p className="lead">{text}</p><Form danger action={action} onCancel={onClose} onSubmit={async () => { await onYes(); onClose(); }} /></Dialog>;

/** Something the toast can take back, such as removing a part from the cart. */
export interface Undo { label: string; run: () => void }
const ToastCtx = createContext<(t: string, undo?: Undo) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: ReactNode }) {
  const [t, set] = useState<{ id: number; text: string; undo?: Undo } | null>(null), [hold, setHold] = useState(false);
  const [show] = useState(() => (text: string, undo?: Undo) => { setHold(false); set({ id: Date.now(), text, undo }); });
  useEffect(() => { if (!t || hold) return; const x = setTimeout(() => set(null), t.undo ? 7000 : 3800); return () => clearTimeout(x); }, [t, hold]); // pointing at it, or reaching it by keyboard, keeps it open
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="toast-zone" role="status">
        <AnimatePresence>{t && <motion.div key={t.id} className={t.undo ? "toast toast-undo" : "toast"} initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0, scale: 0.94 }} transition={{ type: "spring", stiffness: 520, damping: 38 }} onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>{t.text}{t.undo && <button type="button" onClick={() => { t.undo!.run(); set(null); }}><svg className={hold ? "hold" : ""} width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle className="ring" cx="12" cy="12" r="10" pathLength="1" /><path d="M8 11h5.5a2.5 2.5 0 0 1 0 5H11M8 11l2.5-2.5M8 11l2.5 2.5" /></svg>{t.undo.label}</button>}</motion.div>}</AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

const TONE: Record<string, string> = {
  paid: "good", completed: "good", delivered: "good", approved: "good", in: "good", unpaid: "warn", low: "warn", placed: "gold", new: "gold", quotation: "gold", quote: "gold", confirmed: "info", packed: "info", shipped: "info", in_progress: "info", testing: "info",
  out: "bad", delayed: "bad", cancelled: "bad", refunded: "bad", dropped: "bad", high: "bad", medium: "warn", wastage: "bad", purchase: "good", return: "info",
};
export const Status = ({ v, children }: { v: string; children: ReactNode }) => <span className={`status ${TONE[v] ?? "mute"}`}>{children}</span>;

export function State({ error, loading, has, retry, children }: { error?: string; loading: boolean; has: boolean; retry?: () => void; children: ReactNode }) {
  if (error && !has) return <div className="empty"><p>{error}</p>{retry && <button className="btn" onClick={retry}>Try again</button>}</div>;
  if (!has) return loading ? <Loader /> : null;
  return <div className={loading ? "refreshing" : undefined}>{children}</div>;
}
export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="empty"><p>{children}</p>{action}</div>;

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages < 2) return null;
  return <nav className="pager" aria-label="Pages"><button className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button className="btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button></nav>;
}

export interface Range { period: Period; from?: string; to?: string }
export const startRange = (period: Period): Range => ({ period, ...periodRange(period) });
export function PeriodPicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="period">
      <select aria-label="Period" value={value.period} onChange={(e) => { const p = e.target.value as Period; onChange(p === "custom" ? { ...value, period: p } : startRange(p)); }}>
        {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {value.period === "custom" && <>
        <input type="date" aria-label="From" value={value.from ?? ""} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value || undefined })} />
        <input type="date" aria-label="To" value={value.to ?? ""} min={value.from} onChange={(e) => onChange({ ...value, to: e.target.value || undefined })} />
      </>}
    </div>
  );
}

import { Pencil, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { label, PRIORITIES, TASK_STATUS } from "../../shared/constants.ts";
import { del, patch, post, useApi } from "../api.ts";
import { day, num } from "../format.ts";
import { useSession } from "../session.tsx";
import { Area, Check, Confirm, Dialog, Empty, Form, Input, Select, State, Status, useToast } from "../ui/kit.tsx";
import { Act, Head, Stats } from "./bits.tsx";
import { saveExcel } from "./excel.ts";

interface T { id: number; title: string; notes: string; assignee_id: number; assignee: string; assigned_by: string | null; priority: string; category: string; deadline: string | null; subtasks: { title: string; done: boolean }[]; status: string }
/** Ticks at once, and unticks itself if saving fails. */
function Step({ s, save }: { s: { title: string; done: boolean }; save: (v: boolean) => Promise<void> }) {
  const [done, setDone] = useState(s.done), toast = useToast();
  return <Check label={s.title} checked={done} onChange={(v) => { setDone(v); save(v).catch((e: Error) => { setDone(!v); toast(e.message); }); }} />;
}

const progress = (t: T) => (t.status === "completed" ? 100 : t.subtasks.length ? Math.round((t.subtasks.filter((s) => s.done).length / t.subtasks.length) * 100) : 0);

function TaskDialog({ t, onClose, onDone }: { t?: T; onClose: () => void; onDone: () => void }) {
  const team = useApi<{ id: number; name: string }[]>("/admin/team"), toast = useToast(), { me } = useSession();
  const [f, setF] = useState({ title: t?.title ?? "", notes: t?.notes ?? "", assignee: String(t?.assignee_id ?? me?.id ?? ""), priority: t?.priority ?? "medium", category: t?.category ?? "General", deadline: t?.deadline ?? "", subs: t?.subtasks.map((s) => s.title).join("\n") ?? "" }), set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  return (
    <Dialog title={t ? "Edit task" : "Assign a task"} onClose={onClose}><Form action={t ? "Save task" : "Assign task"} onCancel={onClose} onSubmit={async () => {
      const subtasks = f.subs.split("\n").map((s) => s.trim()).filter(Boolean).map((title) => ({ title, done: t?.subtasks.find((s) => s.title === title)?.done ?? false }));
      const d = { title: f.title, notes: f.notes, assignee_id: Number(f.assignee), priority: f.priority, category: f.category, deadline: f.deadline || null, subtasks };
      if (t) await patch(`/admin/tasks/${t.id}`, d); else await post("/admin/tasks", d);
      toast(t ? "Task saved" : "Task assigned"); onDone(); onClose();
    }}>
      <Input label="Task" value={f.title} onChange={set("title")} required wide maxLength={200} /><Select label="Assign to" value={f.assignee} onChange={set("assignee")} options={(team.data ?? []).map((p) => [String(p.id), p.name] as const)} /><Input label="Deadline" type="date" value={f.deadline} onChange={set("deadline")} />
      <Select label="Priority" value={f.priority} onChange={set("priority")} options={PRIORITIES.map((p) => [p, label(p)] as const)} /><Input label="Category" value={f.category} onChange={set("category")} required maxLength={60} /><Area label="Steps" hint="One per line. Progress is worked out from these." value={f.subs} onChange={set("subs")} rows={4} /><Area label="Notes" value={f.notes} onChange={set("notes")} maxLength={2000} />
    </Form></Dialog>
  );
}

export default function Tasks() {
  const { me } = useSession(), admin = me?.role === "admin", toast = useToast(), r = useApi<T[]>("/admin/tasks"), [sp, setSp] = useSearchParams(), status = sp.get("status") ?? "", setStatus = (v: string) => setSp(v && v !== status ? { status: v } : {});
  const [q, setQ] = useState(""), [who, setWho] = useState(""), [prio, setPrio] = useState(""), [edit, setEdit] = useState<T | true | null>(null), [gone, setGone] = useState<T | null>(null), [open, setOpen] = useState<number | null>(null), all = r.data ?? [], n = (s: string) => all.filter((t) => t.status === s).length;
  const rows = all.filter((t) => (!status || t.status === status) && (!who || t.assignee === who) && (!prio || t.priority === prio) && `${t.title} ${t.assignee} ${t.notes} ${t.category}`.toLowerCase().includes(q.toLowerCase()));
  const save = async (t: T, d: object, msg: string) => { await patch(`/admin/tasks/${t.id}`, d); toast(msg); await r.reload(); };
  return (
    <>
      <Head title="Tasks"><Act run={() => saveExcel("tasks", rows, [["Task", (t) => t.title, 40], ["Assigned to", (t) => t.assignee, 20], ["Status", (t) => label(t.status)], ["Priority", (t) => label(t.priority)], ["Category", (t) => t.category], ["Deadline", (t) => t.deadline], ["Progress %", progress], ["Notes", (t) => t.notes, 50]])}>Export Excel</Act>{admin && <button className="btn btn-main" onClick={() => setEdit(true)}>Assign task</button>}</Head>
      <State {...r} has={!!r.data} retry={r.reload}>
        <Stats items={[{ label: "All tasks", value: num(all.length), onClick: () => setStatus(""), on: !status }, ...(["assigned", "in_progress", "delayed", "completed"] as const).map((s) => ({ label: { assigned: "Not started", in_progress: "In progress", delayed: "Past deadline", completed: "Completed" }[s], value: num(n(s)), onClick: () => setStatus(s), on: status === s }))]} />
        <div className="filters"><input type="search" aria-label="Search tasks" placeholder="Task, person or note" value={q} onChange={(e) => setQ(e.target.value)} />{admin && <select aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{[...new Set(all.map((t) => t.assignee))].map((a) => <option key={a}>{a}</option>)}</select>}<select aria-label="Priority" value={prio} onChange={(e) => setPrio(e.target.value)}><option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{label(p)}</option>)}</select></div>
        {rows.length ? <ul className="tasks">{rows.map((t) => <li key={t.id}>
          <div className="task-row"><button className="task-title" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>{t.title}<small>{t.assignee}, {t.category}</small></button><Status v={t.priority === "low" ? "" : t.priority}>{label(t.priority)} priority</Status><span className={t.status === "delayed" ? "bad" : ""}>{t.deadline ? `Due ${day(t.deadline)}` : "No deadline"}</span><Status v={t.status}>{label(t.status)}</Status><span className="meter" role="progressbar" aria-label="Progress" aria-valuenow={progress(t)}><motion.i animate={{ width: `${progress(t)}%` }} /></span><span className="n">{progress(t)}%</span>
            <span className="acts">{admin && <><button className="icon" aria-label={`Edit ${t.title}`} onClick={() => setEdit(t)}><Pencil size={17} /></button><button className="icon" aria-label={`Delete ${t.title}`} onClick={() => setGone(t)}><Trash2 size={17} /></button></>}</span></div>
          <AnimatePresence initial={false}>{open === t.id && <motion.div className="task-more" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}><div>{t.notes && <p>{t.notes}</p>}{t.subtasks.map((s, i) => <Step key={i} s={s} save={(v) => save(t, { subtasks: t.subtasks.map((x, j) => (i === j ? { ...x, done: v } : x)), ...(t.status === "assigned" ? { status: "in_progress" } : {}) }, "Progress saved")} />)}
            <div className="actions">{TASK_STATUS.filter((s) => s !== t.status).map((s) => <Act key={s} run={() => save(t, { status: s }, `Marked as ${label(s).toLowerCase()}`)}>{{ assigned: "Mark not started", in_progress: "Mark in progress", completed: "Mark completed" }[s]}</Act>)}</div></div></motion.div>}</AnimatePresence>
        </li>)}</ul> : <Empty>{all.length ? "No tasks match these filters." : admin ? "No tasks yet. Assign the first one." : "Nothing is assigned to you."}</Empty>}
      </State>
      {edit && <TaskDialog t={edit === true ? undefined : edit} onClose={() => setEdit(null)} onDone={() => void r.reload()} />}
      {gone && <Confirm title="Delete this task?" text={`“${gone.title}” will be removed for ${gone.assignee}. This can't be undone.`} action="Delete task" onClose={() => setGone(null)} onYes={async () => { await del(`/admin/tasks/${gone.id}`); toast("Task deleted"); await r.reload(); }} />}
    </>
  );
}

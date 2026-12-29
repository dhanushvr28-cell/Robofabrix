import { z } from "zod";
import { PRIORITIES, TASK_STATUS } from "../../shared/constants.ts";
import { audit, body, f, fail, idParam, route } from "../core.ts";

const subtasks = z.array(z.strictObject({ title: f.req(200), done: z.boolean() })).max(40);

// Admins see every task. Employees see and update only their own.
route("get", "/admin/tasks", "tasks", async (c) => {
  const sql = c.get("sql"), me = c.get("user")!;
  return c.json(await sql`select t.id, t.title, t.notes, t.assignee_id, a.name as assignee, b.name as assigned_by, t.priority, t.category, t.deadline, t.subtasks,
      case when t.status <> 'completed' and t.deadline < (now() at time zone 'Asia/Kolkata')::date then 'delayed' else t.status end as status
    from tasks t join users a on a.id = t.assignee_id left join users b on b.id = t.created_by ${me.role === "admin" ? sql`` : sql`where t.assignee_id = ${me.id}`} order by (t.status = 'completed'), t.deadline nulls last, t.id desc limit 1000`);
});

const task = { title: f.req(200), notes: f.text(2000), assignee_id: z.number().int().positive(), priority: z.enum(PRIORITIES), category: f.req(60), deadline: f.date.nullable(), subtasks };

route("post", "/admin/tasks", "admin", async (c) => {
  const b = await body(c, z.strictObject({ ...task, notes: task.notes.default(""), subtasks: subtasks.default([]) })), sql = c.get("sql");
  const [who] = await sql`select 1 from users where id = ${b.assignee_id} and role <> 'customer' and active`;
  if (!who) fail(400, "Choose an active team member.");
  const [t] = await sql`insert into tasks (title, notes, assignee_id, created_by, priority, category, deadline, subtasks) values (${b.title}, ${b.notes}, ${b.assignee_id}, ${c.get("user")!.id}, ${b.priority}, ${b.category}, ${b.deadline}, ${sql.json(b.subtasks)}) returning id`;
  await audit(c, sql, "assigned", "task", t!.id, { title: b.title });
  return c.json(t, 201);
});

route("patch", "/admin/tasks/:id", "tasks", async (c) => {
  const id = idParam(c), sql = c.get("sql"), me = c.get("user")!;
  const mine = z.strictObject({ status: z.enum(TASK_STATUS), subtasks }).partial();
  const b: Record<string, unknown> = await body(c, me.role === "admin" ? z.strictObject({ ...task, status: z.enum(TASK_STATUS) }).partial() : mine);
  if (!Object.keys(b).length) fail(400, "Nothing to change.");
  if (b.assignee_id) {
    const [who] = await sql`select 1 from users where id = ${b.assignee_id as number} and role <> 'customer' and active`;
    if (!who) fail(400, "Choose an active team member.");
  }
  if (b.subtasks) b.subtasks = sql.json(b.subtasks as []);
  const [r] = await sql`update tasks set ${sql(b as Record<string, string>)} where id = ${id} ${me.role === "admin" ? sql`` : sql`and assignee_id = ${me.id}`} returning id`;
  if (!r) fail(404, "That task no longer exists.");
  return c.json({ ok: true });
});

route("delete", "/admin/tasks/:id", "admin", async (c) => {
  const [r] = await c.get("sql")`delete from tasks where id = ${idParam(c)} returning title`;
  if (!r) fail(404, "That task no longer exists.");
  await audit(c, c.get("sql"), "deleted", "task", idParam(c), { title: r.title });
  return c.json({ ok: true });
});

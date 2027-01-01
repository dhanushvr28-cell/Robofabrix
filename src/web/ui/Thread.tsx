import { stamp } from "../format.ts";

export interface Message { id: number; body: string; created_at: string; name: string; internal?: boolean; mine?: boolean; role?: string }
/** A ticket's messages, oldest first. The reader's own side sits on the right. */
export const Thread = ({ messages, staff }: { messages: Message[]; staff?: boolean }) => (
  <ol className="thread">{messages.map((m) => {
    const note = m.name === "Update", own = staff ? m.role !== "customer" : m.mine;
    return <li key={m.id} className={note ? "update" : `${own ? "own" : ""} ${m.internal ? "internal" : ""}`}><header><strong>{m.name}</strong>{m.internal && <em>Staff only</em>}<time>{stamp(m.created_at)}</time></header><p>{m.body}</p></li>;
  })}</ol>
);

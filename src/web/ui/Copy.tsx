import { useState } from "react";
import { CopyIcon } from "./motion.tsx";

export function CopyButton({ text, what }: { text: string; what?: string }) {
  const [done, setDone] = useState(false), name = what ?? text;
  return <button type="button" className="icon" aria-label={done ? "Copied" : `Copy ${name}`} title={done ? "Copied" : "Copy"} onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => {}); }}><CopyIcon done={done} /></button>;
}

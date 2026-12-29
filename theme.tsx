import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

const now = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** The current theme, kept in step with the page. */
export function useTheme() {
  const [t, set] = useState(now);
  useEffect(() => { const o = new MutationObserver(() => set(now())); o.observe(document.documentElement, { attributeFilter: ["data-theme"] }); return () => o.disconnect(); }, []);
  useEffect(() => { document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#000000" : "#f6f1e6"); }, [t]);
  return t;
}

export function ThemeButton() {
  const t = useTheme(), next = t === "dark" ? "light" : "dark";
  return <button type="button" className="icon" aria-label={`Use the ${next} theme`} title={`Use the ${next} theme`} onClick={() => { document.documentElement.dataset.theme = next; try { localStorage.setItem("rf-theme", next); } catch { /* private window */ } }}>{t === "dark" ? <Sun size={20} /> : <Moon size={20} />}</button>;
}

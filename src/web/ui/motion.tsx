import { motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { inr } from "../format.ts";

/** One spring for everything that answers a tap. Springs keep their speed when interrupted, so a second tap half way never jumps. */
export const SPRING = { type: "spring", stiffness: 520, damping: 38 } as const;

/** An amount in paise that counts up or down to its new value. Screen readers hear only the final amount. */
export function Count({ paise }: { paise: number }) {
  const calm = useReducedMotion(), to = useRef(paise), v = useSpring(paise, { stiffness: 260, damping: 34 });
  to.current = paise;
  useEffect(() => { if (calm) v.jump(paise); else v.set(paise); }, [paise, calm, v]);
  const text = useTransform(v, (n) => inr(Math.abs(n - to.current) < 60 ? to.current : Math.round(n / 100) * 100));
  return <span className="count"><motion.span aria-hidden="true">{text}</motion.span><span className="sr">{inr(paise)}</span></span>;
}

/** Leans its button towards the mouse and springs back. Does nothing for touch or reduced motion. */
export function Magnetic({ children }: { children: ReactNode }) {
  const calm = useReducedMotion(), box = useRef<HTMLSpanElement>(null), soft = { stiffness: 320, damping: 20, mass: 0.6 }, x = useSpring(0, soft), y = useSpring(0, soft);
  const move = (e: PointerEvent) => { if (calm || e.pointerType !== "mouse" || !box.current) return; const r = box.current.getBoundingClientRect(); x.set((e.clientX - r.left - r.width / 2) * 0.22); y.set((e.clientY - r.top - r.height / 2) * 0.32); };
  return <span ref={box} className="magnet" onPointerMove={move} onPointerLeave={() => { x.set(0); y.set(0); }}><motion.span style={{ x, y }}>{children}</motion.span></span>;
}

const line = { stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", fill: "none" } as const, still = { width: 22, height: 22, viewBox: "0 0 24 24", "aria-hidden": true } as const;

/** Three bars that turn into a cross. */
export const MenuIcon = ({ open }: { open: boolean }) => (
  <svg {...still}>
    <motion.line {...line} x1={4} x2={20} y1={12} y2={12} initial={false} animate={open ? { y: 0, rotate: 45 } : { y: -6, rotate: 0 }} transition={SPRING} />
    <motion.line {...line} x1={4} x2={20} y1={12} y2={12} initial={false} animate={{ scaleX: open ? 0 : 1, opacity: open ? 0 : 1 }} transition={SPRING} />
    <motion.line {...line} x1={4} x2={20} y1={12} y2={12} initial={false} animate={open ? { y: 0, rotate: -45 } : { y: 6, rotate: 0 }} transition={SPRING} />
  </svg>
);

/** A sun whose rays pull in as a shadow slides across to make a moon. */
export const ThemeIcon = ({ moon }: { moon: boolean }) => (
  <svg {...still}>
    <mask id="rf-moon"><rect width="24" height="24" fill="#fff" /><motion.circle r={7} fill="#000" initial={false} animate={{ cx: moon ? 16.5 : 30, cy: moon ? 7.5 : 0 }} transition={SPRING} /></mask>
    <motion.circle cx={12} cy={12} fill="currentColor" mask="url(#rf-moon)" initial={false} animate={{ r: moon ? 8.5 : 4.6 }} transition={SPRING} />
    <motion.g {...line} initial={false} animate={{ scale: moon ? 0.3 : 1, opacity: moon ? 0 : 1, rotate: moon ? -60 : 0 }} transition={SPRING}>{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <line key={a} x1={12} y1={2} x2={12} y2={4} transform={`rotate(${a} 12 12)`} />)}</motion.g>
  </svg>
);

/** Two sheets (copy) that redraw themselves as a tick. */
export const CopyIcon = ({ done }: { done: boolean }) => (
  <svg {...still} width={19} height={19}>
    <motion.path {...line} strokeLinejoin="round" initial={false} animate={{ d: done ? "M4 12.5 L9.5 18 L20 6.5 L20 6.5 L20 6.5" : "M9 9 L20 9 L20 20 L9 20 L9 9" }} transition={SPRING} />
    <motion.path {...line} strokeLinejoin="round" d="M5 15 H4 V4 H15 V5" initial={false} animate={{ opacity: done ? 0 : 1 }} transition={{ duration: 0.12 }} />
  </svg>
);

/** Which way to slide: 1 when moving forward through a list, -1 when moving back. */
export function useDirection(at: number) {
  const last = useRef({ at, dir: 1 });
  if (last.current.at !== at) last.current = { at, dir: at > last.current.at ? 1 : -1 };
  return last.current.dir;
}
/** Slides its content in from the side the reader is heading towards. Change "id" to swap it. */
export function Slide({ id, dir, children, className }: { id: string | number; dir: number; children: ReactNode; className?: string }) {
  return <motion.div key={id} className={className} initial={{ x: dir * 56, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={SPRING}>{children}</motion.div>;
}
/** The mark that slides behind the chosen tab. */
export const TabMark = ({ id }: { id: string }) => <motion.i layoutId={id} className="tab-on" aria-hidden="true" transition={SPRING} />;

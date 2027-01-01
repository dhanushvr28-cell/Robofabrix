import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "motion/react";
import { useRef } from "react";

const Word = ({ p, at, children }: { p: MotionValue<number>; at: [number, number]; children: string }) => <motion.span style={{ opacity: useTransform(p, at, [0.28, 1]) }}>{children} </motion.span>;

/** A statement whose words darken one by one as the reader scrolls through it. */
export function Ink({ children, className }: { children: string; className?: string }) {
  const box = useRef<HTMLParagraphElement>(null), calm = useReducedMotion(), { scrollYProgress } = useScroll({ target: box, offset: ["start 0.92", "end 0.55"] }), words = children.split(" ");
  if (calm) return <p ref={box} className={className}>{children}</p>;
  return <p ref={box} className={className}>{words.map((w, i) => <Word key={i} p={scrollYProgress} at={[i / words.length, Math.min(1, (i + 3) / words.length)]}>{w}</Word>)}</p>;
}

/** Real steps in order. The line beside them fills as the reader moves down. */
export function Steps({ steps }: { steps: readonly (readonly [string, string])[] }) {
  const box = useRef<HTMLOListElement>(null), calm = useReducedMotion(), { scrollYProgress } = useScroll({ target: box, offset: ["start 0.85", "end 0.6"] });
  return <ol className="route" ref={box}><motion.i aria-hidden="true" className="route-line" style={{ "--go": calm ? 1 : scrollYProgress } as never} />{steps.map(([h, t], i) => <li key={h}><b aria-hidden="true">{i + 1}</b><h3>{h}</h3><p>{t}</p></li>)}</ol>;
}

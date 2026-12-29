import { motion, useReducedMotion } from "motion/react";

const base = import.meta.env.BASE_URL;

export const Mark = ({ size = 34 }: { size?: number }) => <img src={`${base}logo.webp`} width={size} height={size} className="mark" alt="" />;

/** The gear symbol on its own, turning while something loads. "still" stands in for a picture that doesn't exist. */
export function Gear({ still = false }: { still?: boolean }) {
  const calm = useReducedMotion();
  return <span className={still ? "gear gear-still" : "gear"} aria-hidden="true"><motion.img src={`${base}gear.webp`} width={96} height={96} alt="" animate={still ? undefined : calm ? { opacity: [1, 0.45, 1] } : { rotate: 360 }} transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }} /></span>;
}

export const Loader = ({ label = "Loading", full = false }: { label?: string; full?: boolean }) => <div className={full ? "loader loader-full" : "loader"} role="status" aria-label={label}><Gear /></div>;

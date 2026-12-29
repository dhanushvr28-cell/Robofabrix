import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { Source, Spot, View } from "../three/engine.ts";
import { Gear } from "./Mark.tsx";

interface Props { source: Source; name: string; still?: boolean; turn?: boolean; apart?: boolean; disc?: boolean; onFrame?: (spot: Spot) => void; /** Called once the model shows, or once it turns out it can't. */ onReady?: () => void; fallback?: ReactNode }

/** A floating 3D model. "still" draws it once, "turn" lets people drag it round, "disc" puts a plate under it. */
export function Model3D({ source, name, still = false, turn = false, apart = false, disc = false, onFrame, onReady, fallback = <Gear still /> }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), view = useRef<View | null>(null), calls = useRef({ onFrame, onReady }), from = useRef<{ x: number; y: number } | null>(null), [state, setState] = useState<"wait" | "ready" | "off">("wait"), calm = !!useReducedMotion();
  calls.current = { onFrame, onReady };
  useEffect(() => {
    let gone = false;
    setState("wait");
    // The 3D code is a separate download, fetched only when a page shows a model.
    import("../three/engine.ts").then(async ({ View, load }) => {
      const m = await load(source);
      if (gone || !canvas.current) return;
      view.current = new View(canvas.current, m, { still: still || calm, disc, onFrame: (s) => calls.current.onFrame?.(s), onFirst: () => { if (!gone) { setState("ready"); calls.current.onReady?.(); } } });
    }).catch(() => { if (!gone) { setState("off"); calls.current.onReady?.(); } });
    return () => { gone = true; view.current?.destroy(); view.current = null; };
  }, [source, still, calm, disc]);
  useEffect(() => { if (state === "ready") view.current?.explode(apart ? 1 : 0); }, [apart, state]);
  const drag = turn ? {
    tabIndex: 0,
    onPointerDown: (e: PointerEvent) => { from.current = { x: e.clientX, y: e.clientY }; (e.currentTarget as Element).setPointerCapture(e.pointerId); view.current?.hold(true); },
    onPointerMove: (e: PointerEvent) => { if (!from.current) return; view.current?.turn((e.clientX - from.current.x) * 0.01, (e.clientY - from.current.y) * 0.008); from.current = { x: e.clientX, y: e.clientY }; },
    onPointerUp: () => { from.current = null; view.current?.hold(false); }, onPointerCancel: () => { from.current = null; view.current?.hold(false); },
    onKeyDown: (e: KeyboardEvent) => { const d = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key]; if (d) { e.preventDefault(); view.current?.turn(d[0]!, d[1]!); } },
  } : {};
  return <div className={`model${turn ? " model-turn" : ""}${state === "ready" ? " model-ready" : ""}`}>{state === "wait" && <Gear />}{state === "off" ? fallback : <canvas ref={canvas} role="img" aria-label={turn ? `3D model of ${name}. Drag or use the arrow keys to turn it.` : `3D model of ${name}`} {...drag} />}</div>;
}

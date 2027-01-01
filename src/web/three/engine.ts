import { Box3, DirectionalLight, Group, Mesh, NeutralToneMapping, PerspectiveCamera, PMREMGenerator, Scene, Sphere, Vector3, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { ModelKind } from "../../shared/constants.ts";
import type { ModelFile } from "../../shared/model-file.ts";
import { fetchDesign, solidFrom } from "./design.ts";
import { build, POSE } from "./models.ts";
import { SPEED } from "./speed.ts";

/** Where a named part appears on screen, as fractions of the canvas. */
export type Spot = (name: string) => { x: number; y: number };
export interface Options { still?: boolean; disc?: boolean; onFrame?: (spot: Spot) => void; onFirst?: () => void }
/** A built-in model, the address of a posted design, or a design just opened from a STEP file. */
export type Source = ModelKind | `/media/${string}` | ModelFile;

/** Gets a model ready to draw, with its best starting angle: [turn, tilt]. */
export async function load(s: Source): Promise<{ model: Group; pose: [number, number]; mine?: boolean }> {
  if (typeof s !== "string") return { model: solidFrom(s), pose: [-0.62, 0.36], mine: true };
  if (s.startsWith("/")) return { model: (await fetchDesign(s)).clone(), pose: [-0.62, 0.36] };
  return { model: build(s as ModelKind), pose: POSE[s as ModelKind] };
}

// One hidden renderer draws every model, then copies the picture into each product's own canvas.
// Browsers allow only a few 3D contexts per page, so a context per product would break a long list.
let gl: WebGLRenderer | null = null, env: ReturnType<PMREMGenerator["fromScene"]>["texture"], raf = 0, last = 0;
const views = new Set<View>();

function renderer() {
  if (gl) return gl;
  gl = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  gl.toneMapping = NeutralToneMapping; gl.toneMappingExposure = 0.92; gl.autoClear = false;
  const pm = new PMREMGenerator(gl); env = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
  return gl;
}
function tick(t: number) {
  const dt = Math.min((t - last) / 1000, 0.05); last = t;
  let busy = false;
  for (const v of views) if (v.visible && (!v.o.still || v.dirty)) { v.step(dt); v.draw(); busy ||= !v.o.still; }
  raf = busy ? requestAnimationFrame(tick) : 0;
}
const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };

export class View {
  visible = false; dirty = true; o: Options;
  private scene = new Scene(); private cam = new PerspectiveCamera(26, 1, 1, 4000); private spin = new Group(); private model: Group; private radius: number; private low: number; private wide: number;
  private yaw: number; private tilt: number; private tilt0: number; private yaw0: number; private t = Math.random() * 6; private vel = SPEED; private held = false; private apart = 0; private want = 0; private fit = 1;
  private ctx: CanvasRenderingContext2D; private seen: IntersectionObserver; private sized: ResizeObserver; private canvas: HTMLCanvasElement; private mine: boolean;

  constructor(canvas: HTMLCanvasElement, { model, pose, mine }: Awaited<ReturnType<typeof load>>, o: Options) {
    this.canvas = canvas; this.o = o; this.mine = !!mine; renderer();
    this.ctx = canvas.getContext("2d")!;
    this.model = model; [this.yaw, this.tilt] = pose; this.yaw0 = this.yaw; this.tilt0 = this.tilt;
    const b = new Box3().setFromObject(this.model), s = b.getBoundingSphere(new Sphere()), size = b.getSize(new Vector3());
    this.wide = Math.hypot(size.x, size.z) / 2; this.low = (size.y / 2) * Math.cos(this.tilt0) + this.wide * 0.8 * Math.sin(Math.abs(this.tilt0)); this.radius = s.radius; this.model.position.sub(s.center);
    this.spin.add(this.model); this.scene.add(this.spin); this.scene.environment = env; this.scene.environmentIntensity = 0.75;
    const key = new DirectionalLight("#fff", 2.4); key.position.set(-1, 1.6, 1.4); const rim = new DirectionalLight("#fff", 1.5); rim.position.set(1.5, 0.7, -1.2); this.scene.add(key, rim);
    this.seen = new IntersectionObserver(([e]) => { this.visible = e!.isIntersecting; if (this.visible) wake(); }, { rootMargin: "80px" }); this.seen.observe(canvas);
    this.sized = new ResizeObserver(() => { this.dirty = true; wake(); }); this.sized.observe(canvas);
    views.add(this);
  }
  destroy() {
    views.delete(this); this.seen.disconnect(); this.sized.disconnect();
    if (this.mine) this.model.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); o.material.dispose(); } });
  }

  hold(on: boolean) { this.held = on; if (!on) this.vel = SPEED; wake(); }
  turn(dx: number, dy: number) { this.yaw += dx; this.tilt = Math.max(-1.2, Math.min(1.2, this.tilt + dy)); this.dirty = true; wake(); }
  /** 1 takes the model apart, 0 puts it together, and anything between is part way. */
  explode(v: number) {
    this.want = v;
    if (this.o.still) { this.apart = v; this.fit = 1 + v * 0.24; this.yaw = this.yaw0; this.dirty = true; } // no gliding for people who asked for less motion
    wake();
  }

  step(dt: number) {
    if (this.o.still) return;
    this.t += dt; this.apart += (this.want - this.apart) * Math.min(1, dt * 5);
    if (this.held) return;
    if (this.want) {
      // turn back to the angle where every part can be seen
      const d = Math.atan2(Math.sin(this.yaw0 - this.yaw), Math.cos(this.yaw0 - this.yaw)); this.yaw += d * Math.min(1, dt * 5);
    } else this.yaw += this.vel * dt;
    this.tilt += (this.tilt0 - this.tilt) * Math.min(1, dt * 1.5);
  }

  draw() {
    const r = renderer(), dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(this.canvas.clientWidth * dpr), H = Math.round(this.canvas.clientHeight * dpr);
    if (!W || !H) return;
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    const big = r.domElement;
    if (big.width < W || big.height < H) r.setSize(Math.max(big.width, W), Math.max(big.height, H), false);
    const bob = this.o.still ? 0 : Math.sin(this.t * 1.5);
    this.model.children.forEach((c) => { const u = c.userData as { home?: Vector3; pull?: Vector3 }; if (u.home) c.position.copy(u.home).addScaledVector(u.pull!, this.apart); });
    this.spin.rotation.set(this.tilt, this.yaw, 0, "XYZ"); this.spin.position.y = bob * this.radius * 0.055 + this.radius * 0.05;
    this.fit += (1 + this.want * 0.24 - this.fit) * 0.12;
    const aspect = W / H, half = Math.tan((this.cam.fov * Math.PI) / 360), need = (this.radius * 1.02 * this.fit) / Math.sin(Math.atan(half * Math.min(1, aspect)));
    this.cam.aspect = aspect; this.cam.position.set(0, 0, need); this.cam.near = need * 0.2; this.cam.far = need * 3; this.cam.updateProjectionMatrix();
    r.setScissorTest(true); r.setViewport(0, 0, W, H); r.setScissor(0, 0, W, H); r.clear(); r.render(this.scene, this.cam);
    const x = this.ctx; x.clearRect(0, 0, W, H);
    const px = H / 2 / (half * need), y = Math.min(H * 0.95, H / 2 + (this.low + this.radius * 0.17) * px);
    if (this.o.disc && this.apart < 0.99) {
      // the plate a banner design stands over, in the page's own colour
      const w = Math.min(W * 0.46, this.wide * px * 1.2);
      x.save(); x.globalAlpha = 1 - this.apart; x.fillStyle = getComputedStyle(this.canvas).getPropertyValue("--disc") || "#fff"; x.beginPath(); x.ellipse(W / 2, Math.min(y, H - w * 0.17), w, w * 0.17, 0, 0, 7); x.fill(); x.restore();
    }
    if (!this.o.still && this.apart < 0.99) {
      // the shadow spreads and fades as the part rises
      const sw = this.wide * px * (0.78 + bob * 0.03), g = x.createRadialGradient(0, 0, 0, 0, 0, sw); g.addColorStop(0, `rgba(0,0,0,${(0.42 - bob * 0.07) * (1 - this.apart)})`); g.addColorStop(1, "rgba(0,0,0,0)");
      x.save(); x.translate(W / 2, y); x.scale(1, 0.14); x.fillStyle = g; x.beginPath(); x.arc(0, 0, sw, 0, 7); x.fill(); x.restore();
    }
    x.drawImage(big, 0, big.height - H, W, H, 0, 0, W, H);
    this.dirty = false;
    if (this.o.onFirst) { this.o.onFirst(); this.o.onFirst = undefined; }
    this.o.onFrame?.((name) => { const p = new Vector3(); this.model.getObjectByName(name)?.getWorldPosition(p); p.project(this.cam); return { x: (p.x + 1) / 2, y: (1 - p.y) / 2 }; });
  }
}

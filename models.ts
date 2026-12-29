import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, Path, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ModelKind } from "../../shared/constants.ts";

// Every model is built in millimetres. x runs along the robot, y is up, z is the axle.
const mat = (color: string, roughness: number, metalness = 0, extra: object = {}) => new MeshStandardMaterial({ color: new Color(color), roughness, metalness, ...extra });
const M = {
  yellow: mat("#f7c200", 0.4), black: mat("#1b1b1c", 0.55), rubber: mat("#232324", 0.88), steel: mat("#c9ccd0", 0.26, 1), dark: mat("#6d7176", 0.38, 1), brass: mat("#c79a45", 0.3, 1), white: mat("#ececea", 0.5), copper: mat("#c77b4a", 0.35, 1),
  deck: mat("#3a3d41", 0.2, 0.1), roller: mat("#2d2e30", 0.7), red: mat("#c5281c", 0.5),
};
type Mat = keyof typeof M;

/** Joins shapes of one material into a single mesh, so a detailed part costs one draw. */
function solid(m: Mat, ...geos: BufferGeometry[]) {
  const flat = geos.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute("uv"); return n; });
  return new Mesh(mergeGeometries(flat), M[m]);
}
const at = <T extends BufferGeometry>(g: T, x = 0, y = 0, z = 0) => { g.translate(x, y, z); return g; };
const cyl = (r: number, len: number, seg = 40, r2 = r) => new CylinderGeometry(r2, r, len, seg);
const cylZ = (r: number, len: number, seg = 40) => cyl(r, len, seg).rotateX(Math.PI / 2);
const cylX = (r: number, len: number, seg = 40) => cyl(r, len, seg).rotateZ(Math.PI / 2);
const box = (x: number, y: number, z: number) => new BoxGeometry(x, y, z);
function round(w: number, h: number, r: number) {
  const s = new Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y).lineTo(x + w - r, y).absarc(x + w - r, y + r, r, -Math.PI / 2, 0).lineTo(x + w, y + h - r).absarc(x + w - r, y + h - r, r, 0, Math.PI / 2).lineTo(x + r, y + h).absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI).lineTo(x, y + r).absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}
const hole = (s: Shape, x: number, y: number, r: number) => { s.holes.push(new Path().absarc(x, y, r, 0, Math.PI * 2, true)); return s; };
function slot(s: Shape, x: number, y: number, len: number, r: number) { const p = new Path(); p.moveTo(x - len / 2, y - r).absarc(x - len / 2, y, r, Math.PI * 1.5, Math.PI / 2, true).lineTo(x + len / 2, y + r).absarc(x + len / 2, y, r, Math.PI / 2, -Math.PI / 2, true); s.holes.push(p); return s; }
const slab = (s: Shape, depth: number, bevel = 0.6) => at(new ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 24 }), 0, 0, -depth / 2 + bevel);

/** BO gear motor, dual shaft: 70 mm long, 22.5 mm tall, 18.8 mm thick. The shaft is at the origin. */
function boMotor() {
  const g = new Group(), body = hole(hole(round(37, 21.300, 3), 5.500, 8, 1.500), 5.500, -8, 1.500);
  g.add(solid("yellow", at(slab(body, 18.800, 0.600), 7.500, 0, 0), at(slab(hole(round(7, 9, 2), -1.200, 0, 1.500), 3), -14.200, 0, 0), at(cylZ(5.200, 21), 0, 0, 0), at(cylZ(3.200, 20), 17, 0, 0), at(box(3, 22.300, 14), 26, 0, 0)));
  // seam and case screws
  g.add(solid("black", at(slab(round(38.600, 22.900, 3.800), 0.400, 0.050), 7.500, 0, 0)));
  const screws = [[-7.500, 8], [-7.500, -8], [22.500, 8.200], [22.500, -8.200]].flatMap(([x, y]) => [at(cylZ(1.900, 19.900, 20), x, y, 0), at(box(2.600, 0.500, 20.300), x, y, 0)]);
  g.add(solid("steel", ...screws));
  // output shaft with two flats
  const shaft = new Shape().absarc(0, 0, 2.700, -0.820, 0.820).absarc(0, 0, 2.700, Math.PI - 0.820, Math.PI + 0.820);
  g.add(solid("white", at(slab(shaft, 37, 0.300), 0, 0, 0)));
  // motor can: a cylinder with two flat sides
  const can = new Shape().absarc(0, 0, 10, -0.850, 0.850).absarc(0, 0, 10, Math.PI - 0.850, Math.PI + 0.850);
  g.add(solid("steel", at(slab(can, 21, 0.800).rotateY(Math.PI / 2), 38, 0, 0)));
  g.add(solid("white", at(slab(can, 3.500, 0.500).rotateY(Math.PI / 2).scale(1, 0.970, 0.970), 50, 0, 0), at(cylX(2.600, 3, 24), 52.500, 0, 0)));
  g.add(solid("copper", at(box(3.500, 3, 0.500), 53, 0, 5.200), at(box(3.500, 3, 0.500), 53, 0, -5.200)));
  // clip that holds the motor to the gearbox
  g.add(solid("black", at(box(17, 0.900, 6), 34, 8.200, 0), at(box(17, 0.900, 6), 34, -8.200, 0), at(box(1.200, 17.200, 6), 42.600, 0, 0).scale(1, 1, 1)));
  return g;
}

/** 65 × 27 mm wheel with a tread and a five-spoke rim. */
function wheel() {
  const g = new Group(), w = 13.300;
  const tyre = new LatheGeometry([[27.500, -w + 1], [29, -w], [30.600, -w + 0.300], [31.500, -w + 1.800], [31.700, 0], [31.500, w - 1.800], [30.600, w - 0.300], [29, w], [27.500, w - 1], [27.500, -w + 1]].map(([x, y]) => new Vector2(x, y)), 72).rotateX(Math.PI / 2);
  const tread: BufferGeometry[] = [];
  for (let i = 0; i < 40; i++) for (const s of [-1, 1]) tread.push(at(box(1.700, 2.600, 11), 0, 31.200, 0).rotateY(0.280 * s).translate(0, 0, s * 6.400).rotateZ(((i + (s > 0 ? 0.500 : 0)) / 40) * Math.PI * 2));
  g.add(solid("rubber", tyre, ...tread));
  const rim = new LatheGeometry([[27.700, -11.500], [27.700, 11.500], [25.300, 11.500], [24.500, 9], [24.500, -9], [25.300, -11.500], [27.700, -11.500]].map(([x, y]) => new Vector2(x, y)), 72).rotateX(Math.PI / 2);
  const spokes: BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; spokes.push(at(box(5.500, 18, 4), 0, 16, 3).rotateZ(a), at(box(2, 18, 11), 0, 16, 0).rotateZ(a)); }
  const d = new Shape().absarc(0, 0, 7.500, 0, Math.PI * 2); d.holes.push(new Path().absarc(0, 0, 2.750, -0.820, 0.820).absarc(0, 0, 2.750, Math.PI - 0.820, Math.PI + 0.820));
  g.add(solid("yellow", rim, slab(d, 21), ...spokes));
  return g;
}

/** One 80 mm mecanum wheel: ten barrel rollers at 45°. hand is 1 for right, -1 for left. */
function mecanumWheel(hand: 1 | -1) {
  const g = new Group(), R = 40, rc = 31.500, half = 16.500, rollers: BufferGeometry[] = [], pins: BufferGeometry[] = [], ears: BufferGeometry[] = [];
  const barrel: Vector2[] = [new Vector2(0, -half)];
  for (let i = 0; i <= 12; i++) { const s = -half + (i / 12) * half * 2; barrel.push(new Vector2(R - Math.hypot(rc, s * Math.SQRT1_2), s)); }
  barrel.push(new Vector2(0, half));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, place = (b: BufferGeometry) => b.rotateX(Math.PI / 2).rotateY((hand * Math.PI) / 4).translate(0, rc, 0).rotateZ(a);
    rollers.push(place(new LatheGeometry(barrel, 22))); pins.push(place(cyl(1.600, half * 2 + 7, 14)));
    for (const s of [-1, 1]) ears.push(at(box(7, 14, 2.200), hand * s * 12.500, 28.500, s * 14.300).rotateZ(a));
  }
  g.add(solid("roller", ...rollers), solid("steel", ...pins));
  const plate = new Shape().absarc(0, 0, 25, 0, Math.PI * 2);
  for (let i = 0; i < 6; i++) hole(plate, 15.500 * Math.cos((i / 6) * 6.283), 15.500 * Math.sin((i / 6) * 6.283), 4);
  hole(plate, 0, 0, 4);
  g.add(solid("yellow", at(slab(plate, 2.600, 0.400), 0, 0, 14.300), at(slab(plate, 2.600, 0.400), 0, 0, -14.300), ...ears));
  const hub = hole(new Shape().absarc(0, 0, 9, 0, Math.PI * 2), 0, 0, 3);
  g.add(solid("dark", slab(hub, 36, 0.800)));
  return g;
}

function mecanumSet() {
  const g = new Group();
  ([[-46, 44, -1], [46, 44, 1], [-46, -44, 1], [46, -44, -1]] as const).forEach(([x, y, h]) => { const w = mecanumWheel(h); w.position.set(x, y, 0); g.add(w); });
  return g;
}

/** Ball caster, 16 mm high, with a 12 mm steel ball and two mounting ears. */
function caster() {
  const g = new Group(), ear = round(40, 13, 6.400); hole(ear, -15, 0, 1.700); hole(ear, 15, 0, 1.700);
  g.add(solid("dark", at(slab(ear, 2, 0.400).rotateX(Math.PI / 2), 0, 7, 0), at(cyl(10.200, 8, 48), 0, 2.500, 0), new LatheGeometry([[6.300, -4.500], [8.200, -4.500], [10.200, -1.500], [6.300, -1.500], [6.300, -4.500]].map(([x, y]) => new Vector2(x, y)), 48)));
  g.add(solid("steel", at(new SphereGeometry(6, 48, 32), 0, -2, 0)), solid("brass", at(new TorusGeometry(6.500, 0.500, 10, 48).rotateX(Math.PI / 2), 0, -4.500, 0)));
  return g;
}

/** Marks how far a part moves when the model is taken apart. */
const pull = <T extends Group>(g: T, x: number, y: number, z: number) => { g.userData.pull = new Vector3(x, y, z); g.userData.home = g.position.clone(); return g; };

/** Four-wheel chassis kit: two 255 mm decks, four BO motors, four wheels, brass spacers and screws. */
function chassis() {
  const g = new Group(), deck = () => {
    const s = round(255, 104, 16);
    for (const y of [-26, 26]) for (const x of [-88, -44, 0, 44, 88]) slot(s, x, y, 22, 1.900);
    for (const x of [-70, 70]) slot(s, x, 0, 34, 3.500);
    for (const x of [-22, 22]) hole(s, x, 0, 5); for (const x of [-116, 116]) for (const y of [-34, 0, 34]) hole(s, x, y, 1.700);
    return slab(s, 3, 0.350).rotateX(Math.PI / 2);
  };
  const low = new Group(); low.add(solid("deck", deck())); low.position.y = -14; g.add(pull(low, 0, -46, 0));
  const top = new Group(); top.add(solid("deck", deck())); top.position.y = 19; g.add(pull(top, 0, 62, 0));
  const posts: BufferGeometry[] = [], heads: BufferGeometry[] = [];
  for (const x of [-116, 116, 0]) for (const z of x ? [-34, 34] : [-44, 44]) { posts.push(at(cyl(2.600, 30, 6), x, 2.500, z)); heads.push(at(cyl(2.900, 2, 24, 2.300), x, 21.400, z)); }
  const p = new Group(); p.add(solid("brass", ...posts)); g.add(pull(p, 0, 14, 0));
  const h = new Group(); h.add(solid("steel", ...heads)); g.add(pull(h, 0, 82, 0));
  const motor = boMotor(), tyre = wheel();
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const m = new Group(); m.add(motor.clone()); m.position.set(x * 82, 0, z * 36); if (x > 0) m.rotation.y = Math.PI; g.add(pull(m, 0, 0, z * 16)); m.name = `motor${x}${z}`;
    const w = new Group(), t = tyre.clone(); if (z < 0) t.rotation.y = Math.PI; w.add(t); w.position.set(x * 82, 0, z * 68); g.add(pull(w, 0, 0, z * 58)); w.name = `wheel${x}${z}`;
  }
  top.name = "deck";
  return g;
}

const BUILD: Record<ModelKind, () => Group> = { "bo-motor": boMotor, "chassis-4wd": chassis, "wheel-65": wheel, mecanum: mecanumSet, "ball-caster": caster };
/** Best starting angle for each part: [turn, tilt]. */
export const POSE: Record<ModelKind, [number, number]> = { "bo-motor": [-0.6, 0.42], "chassis-4wd": [-0.62, 0.5], "wheel-65": [-0.65, 0.22], mecanum: [-0.75, 0.25], "ball-caster": [-0.45, -0.38] };

const made = new Map<ModelKind, Group>();
export function build(kind: ModelKind) {
  if (!made.has(kind)) made.set(kind, BUILD[kind]());
  const g = made.get(kind)!.clone();
  g.traverse((o) => { if (o.userData.home) { o.userData = { home: (o.userData.home as Vector3), pull: (o.userData.pull as Vector3) }; } });
  return g;
}

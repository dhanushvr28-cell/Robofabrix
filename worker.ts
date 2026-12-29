// Turns a STEP file into the display copy. It runs in a sealed worker: public/_headers gives /step/* no network access,
// so the file can't leave this computer, and the reader never touches the page.
import occt, { type Mesh } from "occt-import-js";
import { MODEL_LIMIT, writeModel, type ModelFile, type Part } from "../../shared/model-file.ts";

export type Answer = { model: ArrayBuffer } | { error: string };
type Color = [number, number, number] | null;

// Smooth enough for a big screen first, then coarser if the design has a lot in it, so shoppers on a phone don't wait for a huge download.
const DETAIL = [[0.0008, 0.35], [0.003, 0.5], [0.008, 0.6], [0.02, 0.8]] as const, TRIANGLES = 90_000;
const srgb = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));

function directions(p: number[], index: number[]) {
  const n = new Array<number>(p.length).fill(0);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3], u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!), v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!);
    const f = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    for (const at of [a, b, c]) for (let k = 0; k < 3; k++) n[at + k]! += f[k]!;
  }
  return n;
}

/** Joins everything of one colour into one part, so a design with hundreds of pieces stays quick to draw. */
function join(meshes: Mesh[]): ModelFile {
  const bag = new Map<string, { color: Part["color"]; p: number[]; n: number[]; i: number[] }>();
  let step = 1; // similar colours are merged when a file has more than the limit
  const paint = (c: Color) => c && (c.map((v) => Math.min(255, Math.round(srgb(v) / step) * step)) as Part["color"]);
  const faces = meshes.flatMap((m) => m.brep_faces.map((f) => f.color ?? m.color ?? null));
  while (new Set(faces.map((c) => String(paint(c)))).size > MODEL_LIMIT.parts) step *= 2;
  for (const m of meshes) {
    const p = m.attributes.position.array, index = m.index.array, n = m.attributes.normal?.array ?? directions(p, index), moved = new Map<string, Int32Array>();
    for (const f of m.brep_faces.length ? m.brep_faces : [{ first: 0, last: index.length / 3 - 1, color: null }]) {
      const color = paint(f.color ?? m.color ?? null), key = String(color);
      let b = bag.get(key), at = moved.get(key);
      if (!b) bag.set(key, (b = { color, p: [], n: [], i: [] }));
      if (!at) moved.set(key, (at = new Int32Array(p.length / 3).fill(-1)));
      for (let t = f.first * 3; t < (f.last + 1) * 3; t += 3) {
        const c = [index[t]!, index[t + 1]!, index[t + 2]!];
        if (c[0] === c[1] || c[1] === c[2] || c[0] === c[2]) continue;
        for (const v of c) {
          if (at[v]! < 0) { at[v] = b.p.length / 3; for (let k = 0; k < 3; k++) { b.p.push(p[v * 3 + k]!); b.n.push(n[v * 3 + k]!); } }
          b.i.push(at[v]!);
        }
      }
    }
  }
  const all = [...bag.values()].filter((b) => b.i.length), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of all) for (let i = 0; i < b.p.length; i++) { const v = b.p[i]!, k = i % 3; if (v < lo[k]!) lo[k] = v; if (v > hi[k]!) hi[k] = v; }
  const size = hi.map((h, k) => h - lo[k]!) as ModelFile["size"];
  const parts = all.map((b): Part => {
    const points = new Uint16Array(b.p.length), normals = new Int16Array(b.n.length);
    for (let i = 0; i < b.p.length; i++) points[i] = Math.round(((b.p[i]! - lo[i % 3]!) / (size[i % 3]! || 1)) * 65535);
    for (let i = 0; i < b.n.length; i += 3) { const l = Math.hypot(b.n[i]!, b.n[i + 1]!, b.n[i + 2]!) || 1; for (let k = 0; k < 3; k++) normals[i + k] = Math.round((b.n[i + k]! / l) * 32767); }
    return { color: b.color, points, normals, index: Uint32Array.from(b.i) };
  });
  return { size, parts };
}

async function read(wasm: ArrayBuffer, file: Uint8Array): Promise<Answer> {
  const cad = await occt({ wasmBinary: wasm, print: () => {}, printErr: () => {} });
  for (const [linearDeflection, angularDeflection] of DETAIL) {
    const last = linearDeflection === DETAIL.at(-1)![0], r = cad.ReadStepFile(file, { linearUnit: "millimeter", linearDeflectionType: "bounding_box_ratio", linearDeflection, angularDeflection });
    if (!r.success || !r.meshes) return { error: "This STEP file couldn't be read. Export it from your CAD program again and try once more." };
    const n = r.meshes.reduce((a, m) => a + m.index.array.length / 3, 0);
    if (!n) return { error: "This file has no solid parts to show. Export the solid model, not a sketch or a drawing." };
    if (n > TRIANGLES && !last) continue;
    const model = writeModel(join(r.meshes));
    if (model.byteLength <= MODEL_LIMIT.bytes) return { model };
  }
  return { error: "This design has too much detail for a web page. Leave out screws and other small parts, then export it again." };
}

const post = (a: Answer) => self.postMessage(a, { transfer: "model" in a ? [a.model] : [] });
self.onmessage = (e: MessageEvent<{ wasm: ArrayBuffer; file: ArrayBuffer }>) => {
  read(e.data.wasm, new Uint8Array(e.data.file)).then(post, () => post({ error: "This design is too large to open here. Export a simpler version and try again." }));
};

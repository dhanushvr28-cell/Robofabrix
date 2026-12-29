// The display copy of a design. The admin's browser makes it from a STEP file, the server checks it, and the shop draws it.
// Little-endian: "RFM1", part count, size in mm (x, y, z), then colour, point count and corner count of each part, then the points, their directions and the triangles.

/** One colour of the design. Points run from 0 to 65535 across the design's size. No colour means the file didn't set one. */
export interface Part { color: [number, number, number] | null; points: Uint16Array; normals: Int16Array; index: Uint32Array }
export interface ModelFile { size: [number, number, number]; parts: Part[] }

export const MODEL_LIMIT = { bytes: 12 * 1024 * 1024, parts: 64 };
const MAGIC = 0x314d4652, HEAD = 20, ROW = 12;

export function writeModel(m: ModelFile): ArrayBuffer {
  const buf = new ArrayBuffer(HEAD + m.parts.reduce((a, p) => a + ROW + p.points.byteLength + p.normals.byteLength + p.index.byteLength, 0)), v = new DataView(buf);
  v.setUint32(0, MAGIC, true); v.setUint32(4, m.parts.length, true); m.size.forEach((s, i) => v.setFloat32(8 + i * 4, s, true));
  let at = HEAD + ROW * m.parts.length;
  m.parts.forEach((p, i) => {
    const r = HEAD + ROW * i;
    if (p.color) { p.color.forEach((c, k) => v.setUint8(r + k, c)); v.setUint8(r + 3, 1); }
    v.setUint32(r + 4, p.points.length / 3, true); v.setUint32(r + 8, p.index.length, true);
    new Uint16Array(buf, at, p.points.length).set(p.points); at += p.points.byteLength;
    new Int16Array(buf, at, p.normals.length).set(p.normals); at += p.normals.byteLength;
    new Uint32Array(buf, at, p.index.length).set(p.index); at += p.index.byteLength;
  });
  return buf;
}

/** Reads a display copy, or returns null if a single byte is out of place. */
export function readModel(buf: ArrayBuffer): ModelFile | null {
  if (buf.byteLength < HEAD + ROW || buf.byteLength > MODEL_LIMIT.bytes) return null;
  const v = new DataView(buf), count = v.getUint32(4, true);
  if (v.getUint32(0, true) !== MAGIC || count < 1 || count > MODEL_LIMIT.parts) return null;
  const size = [8, 12, 16].map((o) => v.getFloat32(o, true)) as ModelFile["size"];
  if (!size.every((s) => Number.isFinite(s) && s >= 0 && s < 1e7) || Math.max(...size) <= 0) return null;
  let at = HEAD + ROW * count;
  if (at > buf.byteLength) return null;
  const parts: Part[] = [];
  for (let i = 0; i < count; i++) {
    const r = HEAD + ROW * i, n = v.getUint32(r + 4, true), k = v.getUint32(r + 8, true), own = v.getUint8(r + 3);
    if (own > 1 || n < 3 || k < 3 || k % 3 || at + n * 12 + k * 4 > buf.byteLength) return null;
    const points = new Uint16Array(buf, at, n * 3), normals = new Int16Array(buf, at + n * 6, n * 3), index = new Uint32Array(buf, at + n * 12, k);
    for (const x of index) if (x >= n) return null;
    parts.push({ color: own ? [v.getUint8(r), v.getUint8(r + 1), v.getUint8(r + 2)] : null, points, normals, index });
    at += n * 12 + k * 4;
  }
  return at === buf.byteLength ? { size, parts } : null;
}

/** Tips a design a quarter turn, so it can stand the right way up: "x" tips it forward, "z" tips it sideways. */
export function tip(m: ModelFile, axis: "x" | "z"): ModelFile {
  const [x, y, z] = m.size, turn = <T extends Uint16Array | Int16Array>(a: T, flip: (v: number) => number) => {
    const o = a.slice() as T;
    for (let i = 0; i < a.length; i += 3) {
      if (axis === "x") { o[i + 1] = a[i + 2]!; o[i + 2] = flip(a[i + 1]!); } else { o[i] = flip(a[i + 1]!); o[i + 1] = a[i]!; }
    }
    return o;
  };
  return { size: axis === "x" ? [x, z, y] : [y, x, z], parts: m.parts.map((p) => ({ ...p, points: turn(p.points, (v) => 65535 - v), normals: turn(p.normals, (v) => -v) })) };
}

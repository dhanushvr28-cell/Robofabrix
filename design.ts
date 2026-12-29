import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshStandardMaterial, SRGBColorSpace } from "three";
import { readModel, type ModelFile, type Part } from "../../shared/model-file.ts";

/** Gives each colour from a STEP file a believable surface: mid greys look like metal, everything else like plastic. */
function surface(c: Part["color"]) {
  const [r, g, b] = c ?? [176, 178, 180], hi = Math.max(r, g, b), grey = hi - Math.min(r, g, b) < 22, metal = grey && hi > 80 && hi < 225;
  return new MeshStandardMaterial({ color: new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace), roughness: metal ? 0.34 : hi < 60 ? 0.5 : 0.42, metalness: metal ? 0.85 : 0, side: DoubleSide });
}

/** Builds the 3D shape of a posted design. Smooth surfaces only: no edge lines, no wireframe. */
export function solidFrom(m: ModelFile) {
  const g = new Group();
  for (const p of m.parts) {
    const geo = new BufferGeometry(), xyz = new Float32Array(p.points.length);
    for (let i = 0; i < xyz.length; i++) xyz[i] = (p.points[i]! / 65535 - 0.5) * m.size[i % 3]!;
    geo.setAttribute("position", new BufferAttribute(xyz, 3)); geo.setAttribute("normal", new BufferAttribute(p.normals, 3, true)); geo.setIndex(new BufferAttribute(p.index, 1));
    g.add(new Mesh(geo, surface(p.color)));
  }
  return g;
}

const kept = new Map<string, Promise<Group>>();
/** Downloads a posted design once, then reuses it. */
export function fetchDesign(url: string) {
  let g = kept.get(url);
  if (!g) {
    g = fetch(url).then(async (r) => { const m = r.ok ? readModel(await r.arrayBuffer()) : null; if (!m) throw new Error("This design didn't load."); return solidFrom(m); });
    g.catch(() => kept.delete(url)); kept.set(url, g);
  }
  return g;
}

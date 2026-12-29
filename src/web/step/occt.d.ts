// The parts of occt-import-js this site uses. It wraps OpenCascade, the CAD kernel that FreeCAD is built on.
declare module "occt-import-js" {
  export interface Mesh {
    color?: [number, number, number];
    brep_faces: { first: number; last: number; color: [number, number, number] | null }[];
    attributes: { position: { array: number[] }; normal?: { array: number[] } };
    index: { array: number[] };
  }
  export interface Options { linearUnit: "millimeter"; linearDeflectionType: "bounding_box_ratio"; linearDeflection: number; angularDeflection: number }
  const init: (o: { wasmBinary: ArrayBuffer; print?: (s: string) => void; printErr?: (s: string) => void }) => Promise<{ ReadStepFile: (file: Uint8Array, o: Options) => { success: boolean; meshes?: Mesh[] } }>;
  export default init;
}

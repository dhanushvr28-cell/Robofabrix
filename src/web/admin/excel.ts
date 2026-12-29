import { get } from "../api.ts";
import { todayIST } from "../format.ts";

type Cell = string | number | null | undefined;
/** Every text cell is written as text, so a name such as "=1+1" can't run as a formula when the file is opened. */
export async function saveExcel<T>(name: string, rows: T[], cols: [header: string, value: (r: T) => Cell, width?: number][]) {
  const { default: write } = await import("write-excel-file/browser");
  const data = [
    cols.map(([h]) => ({ value: h, type: String, fontWeight: "bold" as const })),
    ...rows.map((r) => cols.map(([, v]) => { const x = v(r); return typeof x === "number" ? { value: x, type: Number } : { value: x ?? "", type: String }; })),
  ];
  await write(data, { columns: cols.map(([, , w]) => ({ width: w ?? 16 })), stickyRowsCount: 1 }).toFile(`robofabrix-${name}-${todayIST()}.xlsx`);
}
export async function allPages<T>(path: (page: number) => string) {
  const out: T[] = [];
  for (let page = 1; ; page++) { const r = await get<{ items: T[]; pages: number }>(path(page)); out.push(...r.items); if (page >= r.pages) return out; }
}
export async function readExcel(file: File) {
  const { readSheet } = await import("read-excel-file/browser");
  return (await readSheet(file)) as unknown[][];
}

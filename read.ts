import readerUrl from "occt-import-js/dist/occt-import-js.wasm?url";
import { readModel, type ModelFile } from "../../shared/model-file.ts";
import type { Answer } from "./worker.ts";

const MAX = 60;

/** Opens a STEP file on this computer and returns the copy the banner shows. The STEP file itself is never uploaded. */
export async function readStep(file: File, stop: AbortSignal): Promise<ModelFile> {
  if (file.size > MAX * 1024 * 1024) throw new Error(`Use a STEP file smaller than ${MAX} MB.`);
  if (!(await file.slice(0, 2048).text()).includes("ISO-10303-21")) throw new Error("That isn't a STEP file. Choose one that ends in .step or .stp.");
  const wasm = await fetch(readerUrl, { signal: stop }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("The STEP reader didn't download. Check your connection and choose the file again.")))), bytes = await file.arrayBuffer();
  stop.throwIfAborted();
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  try {
    const answer = await new Promise<Answer>((ok, bad) => {
      worker.onmessage = (e: MessageEvent<Answer>) => ok(e.data);
      worker.onerror = () => bad(new Error("This browser couldn't open the STEP reader. Try the latest Chrome, Edge, Firefox or Safari."));
      stop.addEventListener("abort", () => bad(stop.reason as Error));
      worker.postMessage({ wasm, file: bytes }, [wasm, bytes]);
    });
    if ("error" in answer) throw new Error(answer.error);
    const m = readModel(answer.model);
    if (!m) throw new Error("This STEP file couldn't be prepared for the website. Export it again and try once more.");
    return m;
  } finally { worker.terminate(); }
}

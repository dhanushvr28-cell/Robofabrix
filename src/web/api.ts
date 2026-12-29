import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export async function call<T = unknown>(method: string, path: string, data?: unknown): Promise<T> {
  const form = data instanceof FormData;
  let r: Response;
  try {
    r = await fetch(`/api${path}`, {
      method, credentials: "same-origin",
      headers: data !== undefined && !form ? { "Content-Type": "application/json" } : undefined,
      body: data === undefined ? undefined : form ? data : JSON.stringify(data),
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  const json = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) {
    if (r.status === 401 && path !== "/auth/login") window.dispatchEvent(new Event("rf:signed-out"));
    throw new ApiError(json.error ?? "Something went wrong. Try again.", r.status);
  }
  return json as T;
}
export const get = <T,>(p: string) => call<T>("GET", p);
export const post = <T,>(p: string, d: unknown = {}) => call<T>("POST", p, d);
export const patch = <T,>(p: string, d: unknown) => call<T>("PATCH", p, d);
export const del = <T,>(p: string) => call<T>("DELETE", p);

/** Loads a path and keeps the old data on screen while new data arrives. */
export function useApi<T>(path: string | null) {
  const [s, set] = useState<{ data?: T; /** The path the data came from. It lags behind while new data arrives. */ from?: string; error?: string; loading: boolean }>({ loading: path !== null });
  const run = useRef(0);
  const reload = useCallback(async () => {
    if (path === null) return;
    const id = ++run.current;
    set((o) => ({ ...o, loading: true, error: undefined }));
    try { const data = await get<T>(path); if (id === run.current) set({ data, from: path, loading: false }); }
    catch (e) { if (id === run.current) set((o) => ({ ...o, loading: false, error: (e as Error).message })); }
  }, [path]);
  useEffect(() => { void reload(); return () => { run.current++; }; }, [reload]);
  return { ...s, reload };
}

export function qs(o: Record<string, string | number | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function useDebounced<T>(v: T, ms = 250) {
  const [d, set] = useState(v);
  useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

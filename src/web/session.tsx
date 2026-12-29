import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Module, Role } from "../shared/constants.ts";
import { get } from "./api.ts";

export interface Me { id: number; email: string; name: string; phone: string | null; role: Role; permissions: Module[]; must_change_password: boolean; address: string | null; city: string | null; state: string | null; pincode: string | null }
export interface Config { company_name: string; email: string; phone: string; address: string; gstin: string; delivery_paise: number; free_delivery_over_paise: number; card_payments: boolean; password_reset: boolean }

interface Ctx { me: Me | null; ready: boolean; config: Config; refresh: () => Promise<Me | null>; reloadConfig: () => void; can: (m: Module) => boolean; cart: Record<number, number>; setQty: (id: number, qty: number) => void; clearCart: () => void; count: number }
const C = createContext<Ctx>(null!);
export const useSession = () => useContext(C);

const EMPTY: Config = { company_name: "Robofabrix", email: "robofabrix@gmail.com", phone: "", address: "", gstin: "", delivery_paise: 0, free_delivery_over_paise: 0, card_payments: false, password_reset: false };
const loadCart = (): Record<number, number> => { try { return JSON.parse(localStorage.getItem("rf-cart") ?? "{}"); } catch { return {}; } };

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null), [ready, setReady] = useState(false), [config, setConfig] = useState(EMPTY), [cart, setCart] = useState(loadCart);
  const refresh = useCallback(async () => {
    const r = await get<{ user: Me | null }>("/auth/me").catch(() => ({ user: null }));
    setMe(r.user); setReady(true);
    return r.user;
  }, []);
  const reloadConfig = useCallback(() => { get<Config>("/config").then(setConfig).catch(() => {}); }, []);
  useEffect(() => {
    void refresh(); reloadConfig();
    const out = () => setMe(null);
    window.addEventListener("rf:signed-out", out);
    if (import.meta.env.VITE_PREVIEW) window.addEventListener("rf:preview", () => void refresh());
    return () => window.removeEventListener("rf:signed-out", out);
  }, [refresh, reloadConfig]);
  useEffect(() => { try { localStorage.setItem("rf-cart", JSON.stringify(cart)); } catch { /* private window */ } }, [cart]);
  const v = useMemo<Ctx>(() => ({
    me, ready, config, refresh, reloadConfig, cart,
    can: (m) => !!me && (me.role === "admin" || (me.role === "employee" && me.permissions.includes(m))),
    setQty: (id, qty) => setCart((c) => { const n = { ...c }; if (qty > 0) n[id] = Math.min(qty, 50); else delete n[id]; return n; }),
    clearCart: () => setCart({}),
    count: Object.values(cart).reduce((a, b) => a + b, 0),
  }), [me, ready, config, refresh, reloadConfig, cart]);
  return <C.Provider value={v}>{children}</C.Provider>;
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Module, Role } from "../shared/constants.ts";
import { COMPANY, type Company } from "../shared/company.ts";
import { get } from "./api.ts";

export interface Me { id: number; email: string; name: string; phone: string | null; role: Role; permissions: Module[]; must_change_password: boolean; email_verified: boolean; address: string | null; city: string | null; state: string | null; pincode: string | null }
export interface Config { company_name: string; email: string; phone: string; address: string; gstin: string; state: string; ship_to: "all" | "state"; delivery_paise: number; free_delivery_over_paise: number; cod_on: boolean; cod_limit_paise: number; upi_on: boolean; bank_on: boolean; info: Company; card_payments: boolean; password_reset: boolean }

interface Ctx { me: Me | null; ready: boolean; config: Config; refresh: () => Promise<Me | null>; reloadConfig: () => void; can: (m: Module) => boolean; cart: Record<number, number>; setQty: (id: number, qty: number) => void; clearCart: () => void; count: number; /** Parts kept for later, on this device. */ saved: number[]; save: (id: number, on: boolean) => void }
const C = createContext<Ctx>(null!);
export const useSession = () => useContext(C);

const EMPTY: Config = { company_name: "Robofabrix", email: "robofabrix@gmail.com", phone: "", address: "", gstin: "", state: "", ship_to: "all", delivery_paise: 0, free_delivery_over_paise: 0, cod_on: true, cod_limit_paise: 0, upi_on: true, bank_on: true, info: COMPANY, card_payments: false, password_reset: false };
const loadCart = (): Record<number, number> => { try { return JSON.parse(localStorage.getItem("rf-cart") ?? "{}"); } catch { return {}; } };
const loadSaved = (): number[] => { try { const v = JSON.parse(localStorage.getItem("rf-saved") ?? "[]"); return Array.isArray(v) ? v.filter(Number.isInteger) : []; } catch { return []; } };

/** Where each kind of account starts. */
export const homeOf = (role: Role) => (role === "customer" ? "/account" : role === "technician" ? "/tech" : "/admin");
/** How prices are described. Without a GSTIN the shop charges no GST, so it never says that it does. */
export const taxNote = (c: Config) => (c.gstin ? "GST included" : "all charges included");

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null), [ready, setReady] = useState(false), [config, setConfig] = useState(EMPTY), [cart, setCart] = useState(loadCart), [saved, setSaved] = useState(loadSaved);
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
  useEffect(() => { try { localStorage.setItem("rf-saved", JSON.stringify(saved)); } catch { /* private window */ } }, [saved]);
  const v = useMemo<Ctx>(() => ({
    saved, save: (id, on) => setSaved((l) => (on ? [id, ...l.filter((x) => x !== id)].slice(0, 50) : l.filter((x) => x !== id))),
    me, ready, config, refresh, reloadConfig, cart,
    can: (m) => !!me && (me.role === "admin" || (me.role === "employee" && me.permissions.includes(m))),
    setQty: (id, qty) => setCart((c) => { const n = { ...c }; if (qty > 0) n[id] = Math.min(qty, 50); else delete n[id]; return n; }),
    clearCart: () => setCart({}),
    count: Object.values(cart).reduce((a, b) => a + b, 0),
  }), [me, ready, config, refresh, reloadConfig, cart, saved]);
  return <C.Provider value={v}>{children}</C.Provider>;
}

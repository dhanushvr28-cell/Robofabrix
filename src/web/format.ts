const money0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const money2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });
export const inr = (paise: number) => (paise % 100 === 0 ? money0 : money2).format(paise / 100);
/** For headline figures: nearest rupee. */
export const inr0 = (paise: number) => money0.format(Math.round(paise / 100));
export const num = (n: number) => n.toLocaleString("en-IN");
export const toPaise = (rupees: string) => Math.round(Number(rupees || 0) * 100);
export const toRupees = (paise: number | null | undefined) => (paise === null || paise === undefined ? "" : String(paise / 100));

/** Dates arrive as YYYY-MM-DD and are already Indian time. */
export const day = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "None");
export const stamp = (d: string) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export const PERIODS = [["today", "Today"], ["yesterday", "Yesterday"], ["7d", "Past 7 days"], ["week", "This week"], ["month", "This month"], ["last_month", "Last month"], ["30d", "Past 30 days"], ["fy", "This financial year"], ["all", "All time"], ["custom", "Between two dates"]] as const;
export type Period = (typeof PERIODS)[number][0];

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
export function periodRange(p: Period): { from?: string; to?: string } {
  const t = new Date(`${todayIST()}T00:00:00Z`), y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate(), at = (a: number, b: number, c: number) => iso(new Date(Date.UTC(a, b, c)));
  const today = iso(t);
  switch (p) {
    case "today": return { from: today, to: today };
    case "yesterday": return { from: at(y, m, d - 1), to: at(y, m, d - 1) };
    case "7d": return { from: at(y, m, d - 6), to: today };
    case "week": return { from: at(y, m, d - ((t.getUTCDay() + 6) % 7)), to: today };
    case "month": return { from: at(y, m, 1), to: today };
    case "last_month": return { from: at(y, m - 1, 1), to: at(y, m, 0) };
    case "30d": return { from: at(y, m, d - 29), to: today };
    case "fy": return { from: at(m >= 3 ? y : y - 1, 3, 1), to: today };
    default: return {};
  }
}

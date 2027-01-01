import type { ModelKind } from "../../shared/constants.ts";

export interface Category { name: string; slug: string; art: string; products: number }
export interface ShopItem { id: number; slug: string; sku: string; name: string; price_paise: number; mrp_paise: number | null; stars: number | null; reviews: number; quote_only: boolean; image_key: string | null; model: ModelKind | ""; category: string; category_slug: string; art: string; availability: "in" | "low" | "out" | "quote"; max_qty: number }
/** A design in the home page banner. slug is set when it links to a part on sale. */
export interface Design { id: number; title: string; text: string; model_key: string; slug: string | null }
export interface ShopList { items: ShopItem[]; total: number; page: number; pages: number }
export interface ShopProduct extends ShopItem { gst_rate: number; hsn: string; description: string; specs: [string, string][] }
export const AVAIL = { in: "In stock", low: "Only a few left", out: "Out of stock", quote: "Made to order" };

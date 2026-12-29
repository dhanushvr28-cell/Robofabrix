export const MODULES = ["enquiries", "bills", "pnl", "tasks", "inventory", "reports"] as const;
export type Module = (typeof MODULES)[number];
export type Role = "admin" | "employee" | "customer";

export const MODULE_LABEL: Record<Module, string> = {
  enquiries: "Enquiries", bills: "Bills and orders", pnl: "Profit and loss", tasks: "Tasks",
  inventory: "Inventory", reports: "Reports",
};

export const ENQUIRY_STATUS = ["new", "contacted", "quotation", "approved", "in_progress", "testing", "completed", "dropped"] as const;
export const SOURCES = ["website", "whatsapp", "phone", "walk_in", "email", "other"] as const;
export const CHANNELS = ["ecommerce", "academic"] as const;
export const INVOICE_STATUS = ["placed", "confirmed", "packed", "shipped", "delivered", "cancelled", "refunded"] as const;
export const PAYMENT_MODES = ["cash", "upi", "card", "bank_transfer", "cod", "razorpay"] as const;
export const PRIORITIES = ["low", "medium", "high"] as const;
export const TASK_STATUS = ["assigned", "in_progress", "completed"] as const;
export const MOVEMENTS = ["purchase", "return", "wastage", "adjustment"] as const;
/** Built-in 3D models. A product shows one when its "model" is set. */
export const MODELS = { "bo-motor": "BO gear motor", "chassis-4wd": "Four-wheel chassis", "wheel-65": "65 mm wheel", mecanum: "Mecanum wheel set", "ball-caster": "Ball caster" } as const;
export type ModelKind = keyof typeof MODELS;

const SPECIAL: Record<string, string> = {
  walk_in: "Walk-in", whatsapp: "WhatsApp", upi: "UPI", cod: "Cash on delivery", b2b: "B2B", b2c: "B2C",
  ecommerce: "E-commerce", razorpay: "Razorpay", phone: "Phone call",
};
export const label = (v: string) => SPECIAL[v] ?? (v ? v[0]!.toUpperCase() + v.slice(1).replaceAll("_", " ") : "Not set");

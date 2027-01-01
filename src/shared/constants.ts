export const MODULES = ["enquiries", "support", "bills", "pnl", "tasks", "inventory", "reports"] as const;
export type Module = (typeof MODULES)[number];
export type Role = "admin" | "technician" | "employee" | "customer";

export const MODULE_LABEL: Record<Module, string> = {
  enquiries: "Enquiries", support: "Support tickets", bills: "Bills and orders", pnl: "Profit and loss", tasks: "Tasks",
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
export const TICKET_KINDS = ["order", "payment", "return", "repair", "product", "other"] as const;
export const TICKET_STATUS = ["open", "with_admin", "waiting", "resolved", "closed"] as const;
/** What a technician can do on a repair once an admin has approved it, in order. */
export const REPAIR_STEPS = ["received", "repairing", "testing", "ready", "returned"] as const;
export const TICKET_LABEL: Record<string, string> = { order: "Order or delivery", payment: "Payment or refund", return: "Return or replacement", repair: "Repair or service", product: "Question about a part", other: "Something else", open: "Open", with_admin: "With an admin", waiting: "Waiting for you", resolved: "Resolved", closed: "Closed" };
/** States and union territories, with the code each GSTIN starts with. */
export const STATES: Record<string, string> = {
  "Andaman and Nicobar Islands": "35", "Andhra Pradesh": "37", "Arunachal Pradesh": "12", Assam: "18", Bihar: "10", Chandigarh: "04", Chhattisgarh: "22", "Dadra and Nagar Haveli and Daman and Diu": "26", Delhi: "07", Goa: "30", Gujarat: "24", Haryana: "06", "Himachal Pradesh": "02",
  "Jammu and Kashmir": "01", Jharkhand: "20", Karnataka: "29", Kerala: "32", Ladakh: "38", Lakshadweep: "31", "Madhya Pradesh": "23", Maharashtra: "27", Manipur: "14", Meghalaya: "17", Mizoram: "15", Nagaland: "13", Odisha: "21", Puducherry: "34", Punjab: "03", Rajasthan: "08", Sikkim: "11",
  "Tamil Nadu": "33", Telangana: "36", Tripura: "16", "Uttar Pradesh": "09", Uttarakhand: "05", "West Bengal": "19",
};
export const STATE_NAMES = Object.keys(STATES) as [string, ...string[]];

/** Built-in 3D models. A product shows one when its "model" is set. */
export const MODELS = { "bo-motor": "BO gear motor", "chassis-4wd": "Four-wheel chassis", "wheel-65": "65 mm wheel", mecanum: "Mecanum wheel set", "ball-caster": "Ball caster" } as const;
export type ModelKind = keyof typeof MODELS;

const SPECIAL: Record<string, string> = {
  walk_in: "Walk-in", whatsapp: "WhatsApp", upi: "UPI", cod: "Cash on delivery", b2b: "B2B", b2c: "B2C",
  ecommerce: "E-commerce", razorpay: "Razorpay", phone: "Phone call",
};
export const label = (v: string) => SPECIAL[v] ?? (v ? v[0]!.toUpperCase() + v.slice(1).replaceAll("_", " ") : "Not set");

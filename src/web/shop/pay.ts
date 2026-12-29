import { post } from "../api.ts";

declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open: () => void } } }

/** Opens the Razorpay window. Closing it is fine: the order stays saved and can be paid later. */
export async function payOnline(orderId: number, who: { name: string; email: string; phone: string }, done: () => void) {
  const o = await post<{ key: string; order_id: string; amount: number; number: string }>(`/account/orders/${orderId}/pay`);
  if (!window.Razorpay)
    await new Promise<void>((ok, bad) => { const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => ok(); s.onerror = () => bad(new Error("The payment window couldn't load. Your order is saved, so you can pay from your orders page.")); document.head.appendChild(s); });
  new window.Razorpay!({ key: o.key, order_id: o.order_id, amount: o.amount, currency: "INR", name: "Robofabrix", description: o.number, prefill: { name: who.name, email: who.email, contact: who.phone }, theme: { color: "#000000" }, handler: done, modal: { ondismiss: done } }).open();
}

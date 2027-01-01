import { post } from "../api.ts";

declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open: () => void } } }

/** What came of the payment window: paid, paid but still being confirmed, or closed without paying. */
export type Outcome = "paid" | "checking" | "closed";
export const PAY_NOTE: Record<Outcome, string> = {
  paid: "Payment received. Thank you!",
  checking: "Payment sent. We're waiting for the bank to confirm it.",
  closed: "Payment window closed. Your order is saved, so you can pay whenever you're ready.",
};

/** Opens the Razorpay window. Closing it is fine: the order stays saved and can be paid later. */
export async function payOnline(orderId: number, who: { name: string; email: string; phone: string }, done: (o: Outcome) => void) {
  const o = await post<{ key: string; order_id: string; amount: number; number: string }>(`/account/orders/${orderId}/pay`);
  if (!window.Razorpay)
    await new Promise<void>((ok, bad) => { const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => ok(); s.onerror = () => bad(new Error("The payment window couldn't load. Your order is saved, so you can pay from your orders page.")); document.head.appendChild(s); });
  const check = (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) =>
    post<{ paid: boolean }>(`/account/orders/${orderId}/verify`, { razorpay_payment_id: r.razorpay_payment_id, razorpay_order_id: r.razorpay_order_id, razorpay_signature: r.razorpay_signature }).then((x) => done(x.paid ? "paid" : "checking"), () => done("checking"));
  new window.Razorpay!({ key: o.key, order_id: o.order_id, amount: o.amount, currency: "INR", name: "Robofabrix", description: o.number, prefill: { name: who.name, email: who.email, contact: who.phone }, theme: { color: "#000000" }, handler: check, modal: { ondismiss: () => done("closed") } }).open();
}

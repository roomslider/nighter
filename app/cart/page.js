import CartCheckoutPanel from "./cart-checkout-panel";

export const metadata = { title: "Your order · Nighters" };

export default async function CartPage({ searchParams }) {
  const params = await searchParams;
  const orderId = typeof params.order === "string" ? params.order.slice(0, 100) : "";
  const notice = typeof params.notice === "string" ? params.notice.slice(0, 300) : "";

  return (
    <CartCheckoutPanel
      initialOrderId={orderId}
      initialNotice={notice}
    />
  );
}

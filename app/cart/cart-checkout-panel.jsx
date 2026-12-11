"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AccountPanel from "../account/panel";
import CheckoutPanel from "../checkout/checkout-panel";

export default function CartCheckoutPanel({
  initialOrderId = "",
  initialNotice = ""
}) {
  const router = useRouter();
  const [orderId, setOrderId] = useState(initialOrderId);
  const [notice, setNotice] = useState(initialNotice);

  if (orderId) {
    return (
      <AccountPanel
        key={orderId}
        view="current"
        initialOrderId={orderId}
        initialNotice={notice}
      />
    );
  }

  return (
    <CheckoutPanel
      onOrderPlaced={(order, orderNotice = "") => {
        setOrderId(order.id);
        setNotice(orderNotice);
        const params = new URLSearchParams({ order: order.id });
        if (orderNotice) params.set("notice", orderNotice);
        router.replace(`/cart?${params.toString()}`);
      }}
    />
  );
}

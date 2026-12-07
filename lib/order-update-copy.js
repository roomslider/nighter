export const ORDER_UPDATE_COPY = {
  pending_payment: {
    label: "Payment pending",
    title: "Complete your payment",
    body: "Your order will be confirmed after payment is complete."
  },
  placed: {
    label: "Order placed",
    title: "Order placed",
    body: "We received your order. The kitchen will confirm it shortly."
  },
  accepted: {
    label: "Order confirmed",
    title: "Order confirmed",
    body: "The restaurant accepted your order."
  },
  preparing: {
    label: "Preparing",
    title: "Your order is being prepared",
    body: "The kitchen has started preparing your order."
  },
  ready: {
    label: "Ready for pickup",
    title: "Your order is ready",
    body: "Your order is ready and delivery is being arranged."
  },
  rider_assigned: {
    label: "Rider assigned",
    title: "Rider assigned",
    body: "A delivery rider accepted your order."
  },
  picked_up: {
    label: "Picked up",
    title: "Your order was picked up",
    body: "Your order has been picked up by the delivery rider."
  },
  out_for_delivery: {
    label: "Out for delivery",
    title: "Your order is on the way",
    body: "The delivery rider is on the way to you."
  },
  delivered: {
    label: "Delivered",
    title: "Order delivered",
    body: "Your order has been delivered. Enjoy!"
  },
  rejected: {
    label: "Rejected",
    title: "Order update",
    body: "The restaurant could not accept your order. Check your order details."
  },
  cancelled: {
    label: "Cancelled",
    title: "Order cancelled",
    body: "Your order has been cancelled."
  }
};

export function getOrderUpdateCopy(status) {
  if (typeof status === "string" && Object.hasOwn(ORDER_UPDATE_COPY, status)) {
    return ORDER_UPDATE_COPY[status];
  }
  const label = typeof status === "string" ? status.replaceAll("_", " ") : "updated";
  return {
    label,
    title: "Order update",
    body: `Your order status is now ${label}.`
  };
}

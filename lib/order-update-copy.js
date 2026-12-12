export const ORDER_UPDATE_COPY = {
  pending_payment: {
    label: "Payment pending",
    title: "Complete your payment",
    body: "Your order will be confirmed after payment is complete."
  },
  placed: {
    label: "Order received",
    title: "Order received",
    body: "We received your order."
  },
  accepted: {
    label: "Kitchen accepted",
    title: "Your order was accepted",
    body: "The kitchen has accepted your order."
  },
  preparing: {
    label: "Preparing",
    title: "Your order is being prepared",
    body: "The kitchen is preparing your order."
  },
  ready: {
    label: "Ready for pickup",
    title: "Your order is ready",
    body: "Your order is ready and waiting for rider dispatch."
  },
  rider_assigned: {
    label: "Rider assigned",
    title: "A rider accepted your order",
    body: "A rider is assigned and will pick up your order."
  },
  picked_up: {
    label: "In progress",
    title: "Your order is in progress",
    body: "We're taking care of your order."
  },
  out_for_delivery: {
    label: "Rider dispatched",
    title: "Your rider is on the way",
    body: "Your order is out for delivery."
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

export function getCompactOrderTimeline(events = []) {
  const sortedEvents = [...events].sort((left, right) =>
    new Date(left.created_at).getTime() - new Date(right.created_at).getTime()
  );
  return sortedEvents.reduce((updates, event) => {
    const update = { event, copy: getOrderUpdateCopy(event.status) };
    const previous = updates[updates.length - 1];
    if (previous?.copy.label === update.copy.label) updates[updates.length - 1] = update;
    else updates.push(update);
    return updates;
  }, []);
}

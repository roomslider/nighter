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
    label: "In progress",
    title: "Your order is in progress",
    body: "We're taking care of your order."
  },
  preparing: {
    label: "In progress",
    title: "Your order is in progress",
    body: "We're taking care of your order."
  },
  ready: {
    label: "In progress",
    title: "Your order is in progress",
    body: "We're taking care of your order."
  },
  rider_assigned: {
    label: "In progress",
    title: "Your order is in progress",
    body: "We're taking care of your order."
  },
  picked_up: {
    label: "In progress",
    title: "Your order is in progress",
    body: "We're taking care of your order."
  },
  out_for_delivery: {
    label: "In progress",
    title: "Your order is in progress",
    body: "We're taking care of your order."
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

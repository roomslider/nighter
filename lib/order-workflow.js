export const ORDER_TRANSITIONS = {
  pending_payment: ["cancelled"],
  placed: ["accepted", "rejected", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["picked_up", "cancelled"],
  picked_up: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"],
  rejected: [],
  delivered: [],
  cancelled: []
};

export const RIDER_EARNING_INR = 29;

const LEGACY_TO_WORKFLOW = {
  pending_payment: "pending_payment",
  placed: "placed",
  accepted: "accepted",
  preparing: "preparing",
  ready_for_pickup: "ready",
  out_for_delivery: "out_for_delivery",
  delivered: "delivered",
  cancelled: "cancelled"
};

const WORKFLOW_TO_LEGACY = {
  pending_payment: "pending_payment",
  placed: "placed",
  accepted: "accepted",
  preparing: "preparing",
  ready: "ready_for_pickup",
  picked_up: "ready_for_pickup",
  out_for_delivery: "out_for_delivery",
  delivered: "delivered",
  rejected: "cancelled",
  cancelled: "cancelled"
};

export function workflowStatus(order) {
  return order.workflow_status || LEGACY_TO_WORKFLOW[order.status] || "placed";
}

export function canTransition(from, to) {
  return ORDER_TRANSITIONS[from]?.includes(to) || false;
}

export function legacyOrderStatus(status) {
  const legacy = WORKFLOW_TO_LEGACY[status];
  if (!legacy) throw new Error(`Unknown workflow status: ${status}`);
  return legacy;
}

export async function updateOrderWorkflow(supabase, current, nextStatus, options = {}) {
  const { note = "", fields = {}, expectedAssignedRiderId } = options;
  const update = {
    ...fields,
    workflow_status: nextStatus,
    status: legacyOrderStatus(nextStatus),
    updated_at: new Date().toISOString()
  };
  if (nextStatus === "accepted") update.kitchen_accepted_at = update.updated_at;
  if (nextStatus === "delivered") update.delivered_at = update.updated_at;
  let query = supabase
    .from("orders")
    .update(update)
    .eq("id", current.id)
    .eq("workflow_status", current.workflow_status);
  if (typeof expectedAssignedRiderId === "string") {
    query = query.eq("assigned_rider_id", expectedAssignedRiderId);
  }
  const { data: order, error } = await query
    .select("id,order_number,status,workflow_status,refund_status")
    .maybeSingle();
  if (error) throw error;
  if (!order) return null;

  const { error: eventError } = await supabase.from("order_status_events").insert({
    order_id: order.id,
    status: nextStatus,
    note: note.trim().slice(0, 300)
  });
  if (eventError) throw eventError;
  return order;
}

export function firstName(value) {
  return typeof value === "string" ? value.trim().split(/\s+/)[0] || "" : "";
}

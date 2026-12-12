import { sendStaffPush, staffUserIds } from "./staff-push.js";

export async function notifyPendingKitchenOrders(supabase) {
  const { data: orders, error } = await supabase.rpc("claim_pending_kitchen_alerts");
  if (error) throw error;
  if (!orders?.length) return;

  const kitchenUsers = await staffUserIds(supabase, "kitchen");
  const results = await Promise.all(orders.map((order) => sendStaffPush(
    supabase,
    kitchenUsers,
    {
      title: "New kitchen order",
      body: `Order ${order.order_number} needs a response`,
      url: "/kitchen",
      tag: `kitchen-order-${order.order_id}`,
      role: "kitchen",
      type: "kitchen_order",
      orderId: order.order_id
    }
  )));
  if (results.some((result) => !result.configured || result.sent === 0)) {
    console.warn("Some kitchen order alerts had no active push subscription.");
  }
}

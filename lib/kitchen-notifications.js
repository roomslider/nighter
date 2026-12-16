import { sendStaffPush, staffUserIds } from "./staff-push.js";
import { maskPhoneSuffix } from "./masked-phone.js";

export async function loadKitchenOrderDetails(supabase, orders) {
  const orderIds = [...new Set((orders || [])
    .map((order) => order.order_id)
    .filter((id) => typeof id === "string"))];
  if (!orderIds.length) return new Map();

  const { data, error } = await supabase
    .from("orders")
    .select("id,items,customer_phone")
    .in("id", orderIds);
  if (error) throw error;

  return new Map((data || []).map((order) => {
    const items = Array.isArray(order.items)
      ? order.items.flatMap((item) => {
        if (!item || typeof item !== "object" || typeof item.name !== "string") return [];
        const quantity = Number(item.quantity);
        if (!Number.isSafeInteger(quantity) || quantity <= 0) return [];
        return [`${quantity} × ${item.name.trim()}`];
      })
      : [];
    const fullSummary = items.join("\n") || "Order items unavailable";
    return [order.id, {
      summary: fullSummary.length > 350 ? `${fullSummary.slice(0, 347)}...` : fullSummary,
      customerPhone: maskPhoneSuffix(order.customer_phone)
    }];
  }));
}

export async function notifyPendingKitchenOrders(supabase) {
  const { data: orders, error } = await supabase.rpc("claim_pending_kitchen_alerts");
  if (error) throw error;
  if (!orders?.length) return;

  const details = await loadKitchenOrderDetails(supabase, orders);
  const kitchenUsers = await staffUserIds(supabase, "kitchen");
  const results = await Promise.all(orders.map((order) => sendStaffPush(
    supabase,
    kitchenUsers,
    {
      title: "New kitchen order",
      body: `Customer ${details.get(order.order_id)?.customerPhone || "••••"}:\n${details.get(order.order_id)?.summary || "Order items unavailable"}`,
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

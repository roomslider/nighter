import { configureVapid, sendWebPush } from "./web-push.js";
import { getOrderUpdateCopy } from "./order-update-copy.js";
import { sendUserFcm } from "./firebase-admin.js";

const MISSING_STORAGE_CODES = new Set(["42P01", "PGRST205"]);
const CUSTOMER_NOTIFICATION_STATUSES = new Set([
  "pending_payment",
  "placed",
  "accepted",
  "preparing",
  "ready",
  "rider_assigned",
  "out_for_delivery",
  "delivered",
  "rejected",
  "cancelled"
]);

export async function saveCustomerPushSubscription(supabase, userId, subscription) {
  const { data: existing, error: existingError } = await supabase
    .from("customer_push_subscriptions")
    .select("user_id")
    .eq("endpoint", subscription.endpoint)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing && existing.user_id !== userId) {
    throw Object.assign(new Error("This notification endpoint is already registered to another account."), {
      code: "SUBSCRIPTION_OWNED"
    });
  }
  const { error } = await supabase.from("customer_push_subscriptions").upsert({
    user_id: userId,
    endpoint: subscription.endpoint,
    subscription,
    updated_at: new Date().toISOString()
  }, { onConflict: "endpoint" });
  if (error) throw error;
}

export async function removeCustomerPushSubscription(supabase, userId, endpoint) {
  const { error } = await supabase
    .from("customer_push_subscriptions")
    .delete()
    .eq("user_id", userId)
    .eq("endpoint", endpoint);
  if (error) throw error;
}

export async function notifyCustomerOrderStatus(supabase, customerId, orderNumber, status, details = {}) {
  if (!customerId) return { status: "unavailable", sent: 0 };
  if (!CUSTOMER_NOTIFICATION_STATUSES.has(status)) return { status: "no_major_update", sent: 0 };
  const copy = getOrderUpdateCopy(status);
  const body = status === "accepted" && Number.isInteger(details.prepMinutes)
    ? `The kitchen accepted your order. Estimated preparation time: ${details.prepMinutes} minutes.`
    : copy.body;
  const notification = {
    title: `${copy.title} · ${orderNumber}`,
    body,
    url: "/current-order",
    tag: `order-${orderNumber}-${status}`,
    role: "customer",
    type: "customer_order_update"
  };
  let webConfigured = false;
  let subscriptions = [];
  let webSent = 0;
  let storageMissing = false;

  if (configureVapid()) {
    webConfigured = true;
    const result = await supabase
      .from("customer_push_subscriptions")
      .select("subscription")
      .eq("user_id", customerId);
    if (result.error) {
      if (MISSING_STORAGE_CODES.has(result.error.code)) storageMissing = true;
      else throw result.error;
    } else {
      subscriptions = result.data || [];
      const results = await Promise.allSettled(subscriptions.map(({ subscription }) =>
        sendWebPush(subscription, notification)
      ));
      webSent = results.filter((result) =>
        result.status === "fulfilled" && result.value === true
      ).length;
    }
  }

  const nativeResult = await sendUserFcm(supabase, [customerId], notification);
  const sent = webSent + nativeResult.sent;
  if (sent) return { status: "sent", sent };
  if (!webConfigured && !nativeResult.configured) return { status: "push_not_configured", sent: 0 };
  if (!subscriptions.length && nativeResult.sent === 0) {
    return { status: storageMissing ? "storage_not_configured" : "no_subscription", sent: 0 };
  }
  return {
    status: "delivery_failed",
    sent
  };
}

export async function notifyCustomerOrderStatusSafely(supabase, customerId, orderNumber, status, details) {
  try {
    return await notifyCustomerOrderStatus(supabase, customerId, orderNumber, status, details);
  } catch (error) {
    console.error("Could not send customer order-status push:", error.message);
    return { status: "delivery_failed", sent: 0 };
  }
}

export function customerNotificationWarning(result) {
  switch (result.status) {
    case "storage_not_configured":
      return "Order status saved, but customer push storage is not configured. Apply the Phase 6 database migration.";
    case "push_not_configured":
      return "Order status saved, but push notifications are not configured on the server.";
    case "no_subscription":
      return "Order status saved, but the customer has not enabled push notifications.";
    case "delivery_failed":
      return "Order status saved, but customer push delivery failed.";
    default:
      return null;
  }
}

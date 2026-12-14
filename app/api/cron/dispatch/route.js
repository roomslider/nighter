import { timingSafeEqual } from "node:crypto";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { sendStaffPush, staffUserIds } from "../../../../lib/staff-push.js";
import { loadKitchenOrderSummaries } from "../../../../lib/kitchen-notifications.js";

export const runtime = "nodejs";
export const maxDuration = 60;

function hasCronAuthorization(request) {
  const secret = process.env.CRON_SECRET;
  const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!secret || secret.length < 32 || !token) return false;
  const expected = Buffer.from(secret);
  const actual = Buffer.from(token);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function GET(request) {
  if (!hasCronAuthorization(request)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: offered, error: dispatchError } = await supabase.rpc("process_rider_dispatch_queue");
    if (dispatchError) throw dispatchError;
    const [{ data: kitchenAlerts, error: kitchenError }, { data: adminAlerts, error: adminError },
      { data: waitingRiderAlerts, error: riderAlertError },
      { data: overduePrepAlerts, error: prepAlertError },
      { data: riderReminders, error: riderReminderError }] = await Promise.all([
      supabase.rpc("claim_pending_kitchen_alerts"),
      supabase.rpc("claim_unacknowledged_orders"),
      supabase.rpc("claim_waiting_rider_alerts"),
      supabase.rpc("claim_overdue_preparation_orders"),
      supabase.rpc("claim_rider_offer_reminders")
    ]);
    if (kitchenError || adminError || riderAlertError || prepAlertError || riderReminderError) {
      throw kitchenError || adminError || riderAlertError || prepAlertError || riderReminderError;
    }

    const kitchenUsers = await staffUserIds(supabase, "kitchen");
    const adminUsers = await staffUserIds(supabase, "admin");
    const kitchenSummaries = await loadKitchenOrderSummaries(supabase, kitchenAlerts || []);
    const elapsedMinutes = (seconds) => Math.max(1, Math.ceil(Number(seconds || 0) / 60));
    const riderPushes = (offered || []).map((offer) => sendStaffPush(supabase, [offer.riderId], {
      title: "New delivery offer",
      body: `Order ${offer.orderNumber} · accept within 2 minutes`,
      url: "/rider",
      tag: `rider-offer-${offer.orderId}`,
      role: "rider",
      type: "rider_offer",
      offerId: offer.offerId,
      orderId: offer.orderId,
      expiresAt: offer.expiresAt
    }));
    const riderReminderPushes = (riderReminders || []).map((offer) => sendStaffPush(supabase, [offer.rider_id], {
      title: "Delivery offer waiting",
      body: `Order ${offer.order_number} is still waiting for your response.`,
      url: "/rider",
      tag: `rider-offer-${offer.offer_id}`,
      role: "rider",
      type: "rider_offer",
      offerId: offer.offer_id,
      orderId: offer.order_id
    }));
    const kitchenPushes = (kitchenAlerts || []).map((order) => sendStaffPush(supabase, kitchenUsers, {
      title: "New kitchen order",
      body: `Order ${order.order_number}: ${kitchenSummaries.get(order.order_id) || "Order items unavailable"}`,
      url: "/kitchen",
      tag: `kitchen-order-${order.order_id}`,
      role: "kitchen",
      type: "kitchen_order",
      orderId: order.order_id
    }));
    const adminPushes = (adminAlerts || []).map((order) => sendStaffPush(supabase, adminUsers, {
      title: "Kitchen response is late",
      body: `Kitchen has not accepted or rejected order ${order.order_number} for ${elapsedMinutes(order.delay_seconds)} minute(s).`,
      url: "/admin",
      tag: `unacknowledged-order-${order.order_id}`
    }));
    const dispatchAdminPushes = (waitingRiderAlerts || []).map((order) => sendStaffPush(supabase, adminUsers, {
      title: "Rider response is late",
      body: `Rider has not accepted order ${order.order_number} for ${elapsedMinutes(order.delay_seconds)} minute(s) since kitchen acceptance.`,
      url: "/admin",
      tag: `waiting-rider-order-${order.order_id}`
    }));
    const prepAdminPushes = (overduePrepAlerts || []).map((order) => sendStaffPush(supabase, adminUsers, {
      title: "Kitchen preparation is overdue",
      body: `Order ${order.order_number} is ${elapsedMinutes(order.delay_seconds)} minute(s) past its estimated ready time.`,
      url: "/admin",
      tag: `overdue-preparation-${order.order_id}`
    }));
    await Promise.all([
      ...riderPushes,
      ...riderReminderPushes,
      ...kitchenPushes,
      ...adminPushes,
      ...dispatchAdminPushes,
      ...prepAdminPushes
    ]);

    return Response.json({
      offersCreated: offered?.length || 0,
      riderReminders: riderReminders?.length || 0,
      kitchenAlerts: kitchenAlerts?.length || 0,
      adminAlerts: (adminAlerts?.length || 0) + (waitingRiderAlerts?.length || 0) + (overduePrepAlerts?.length || 0)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Dispatch scheduler failed:", error.message);
    return Response.json({ error: "Dispatch scheduler failed." }, { status: 500 });
  }
}

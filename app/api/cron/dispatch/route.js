import { timingSafeEqual } from "node:crypto";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { sendStaffPush, staffUserIds } from "../../../../lib/staff-push.js";
import { loadKitchenOrderDetails } from "../../../../lib/kitchen-notifications.js";
import { sendUserFcm } from "../../../../lib/firebase-admin.js";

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

async function deliverScheduledAdminNotifications(supabase) {
  const { data: schedules, error: claimError } = await supabase.rpc("claim_due_admin_notification_schedules");
  if (claimError) throw claimError;
  if (!schedules?.length) return 0;

  const { data: appTokens, error: appTokenError } = await supabase
    .from("app_fcm_tokens")
    .select("user_id")
    .eq("role", "customer");
  const { data: staffTokens, error: staffTokenError } = await supabase
    .from("staff_fcm_tokens")
    .select("user_id")
    .eq("role", "customer");
  if (appTokenError || staffTokenError) {
    await Promise.all(schedules.map((schedule) => supabase.rpc("complete_admin_notification_schedule", {
      p_schedule_id: schedule.schedule_id,
      p_scheduled_date: schedule.scheduled_date,
      p_sent: false
    })));
    throw appTokenError || staffTokenError;
  }

  const userIds = [...new Set([
    ...(appTokens || []).map(({ user_id }) => user_id),
    ...(staffTokens || []).map(({ user_id }) => user_id)
  ])];
  let completed = 0;

  for (const schedule of schedules) {
    let delivered = false;
    try {
      if (userIds.length) {
        const result = await sendUserFcm(supabase, userIds, {
          title: schedule.title,
          body: schedule.body,
          url: "/",
          tag: `admin-scheduled-${schedule.schedule_id}-${schedule.scheduled_date}`,
          type: "admin_broadcast"
        });
        if (!result.configured) throw new Error("Native push notifications are not configured.");
      }
      delivered = true;
      const { error: completionError } = await supabase.rpc("complete_admin_notification_schedule", {
        p_schedule_id: schedule.schedule_id,
        p_scheduled_date: schedule.scheduled_date,
        p_sent: true
      });
      if (completionError) throw completionError;
      completed += 1;
    } catch (error) {
      console.error(`Scheduled notification ${schedule.schedule_id} failed:`, error.message);
      if (!delivered) {
        const { error: releaseError } = await supabase.rpc("complete_admin_notification_schedule", {
          p_schedule_id: schedule.schedule_id,
          p_scheduled_date: schedule.scheduled_date,
          p_sent: false
        });
        if (releaseError) console.error("Could not release scheduled notification claim:", releaseError.message);
      }
    }
  }

  return completed;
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
    const kitchenDetails = await loadKitchenOrderDetails(supabase, kitchenAlerts || []);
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
      body: `Customer ${kitchenDetails.get(order.order_id)?.customerPhone || "••••"}:\n${kitchenDetails.get(order.order_id)?.summary || "Order items unavailable"}`,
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

    let scheduledNotifications = 0;
    try {
      scheduledNotifications = await deliverScheduledAdminNotifications(supabase);
    } catch (error) {
      console.error("Could not process scheduled admin notifications:", error.message);
    }

    return Response.json({
      offersCreated: offered?.length || 0,
      riderReminders: riderReminders?.length || 0,
      kitchenAlerts: kitchenAlerts?.length || 0,
      adminAlerts: (adminAlerts?.length || 0) + (waitingRiderAlerts?.length || 0) + (overduePrepAlerts?.length || 0),
      scheduledNotifications
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Dispatch scheduler failed:", error.message);
    return Response.json({ error: "Dispatch scheduler failed." }, { status: 500 });
  }
}

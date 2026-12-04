import { timingSafeEqual } from "node:crypto";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { sendStaffPush, staffUserIds } from "../../../../lib/staff-push.js";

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
      { data: waitingRiderAlerts, error: riderAlertError }] = await Promise.all([
      supabase.rpc("claim_pending_kitchen_alerts"),
      supabase.rpc("claim_unacknowledged_orders"),
      supabase.rpc("claim_waiting_rider_alerts")
    ]);
    if (kitchenError || adminError || riderAlertError) throw kitchenError || adminError || riderAlertError;

    const kitchenUsers = await staffUserIds(supabase, "kitchen");
    const adminUsers = await staffUserIds(supabase, "admin");
    const riderPushes = (offered || []).map((offer) => sendStaffPush(supabase, [offer.riderId], {
      title: "New delivery offer",
      body: `Order ${offer.orderNumber} · accept within 60 seconds`,
      url: "/rider",
      tag: `rider-offer-${offer.offerId}`
    }));
    const kitchenPushes = (kitchenAlerts || []).map((order) => sendStaffPush(supabase, kitchenUsers, {
      title: "New kitchen order",
      body: `Order ${order.order_number} needs a response`,
      url: "/kitchen",
      tag: `kitchen-order-${order.order_id}`
    }));
    const adminPushes = (adminAlerts || []).map((order) => sendStaffPush(supabase, adminUsers, {
      title: "Kitchen acknowledgement overdue",
      body: `Order ${order.order_number} has been unacknowledged for over 60 seconds`,
      url: "/admin",
      tag: `unacknowledged-order-${order.order_id}`
    }));
    const dispatchAdminPushes = (waitingRiderAlerts || []).map((order) => sendStaffPush(supabase, adminUsers, {
      title: "Rider assignment needs attention",
      body: `No rider accepted or was available for order ${order.order_number}; dispatch is retrying.`,
      url: "/admin",
      tag: `waiting-rider-order-${order.order_id}`
    }));
    await Promise.all([...riderPushes, ...kitchenPushes, ...adminPushes, ...dispatchAdminPushes]);

    return Response.json({
      offersCreated: offered?.length || 0,
      kitchenAlerts: kitchenAlerts?.length || 0,
      adminAlerts: (adminAlerts?.length || 0) + (waitingRiderAlerts?.length || 0)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Dispatch scheduler failed:", error.message);
    return Response.json({ error: "Dispatch scheduler failed." }, { status: 500 });
  }
}

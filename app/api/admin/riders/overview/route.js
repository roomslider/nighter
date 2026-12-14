import { getSupabaseAdmin } from "../../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../../lib/auth.js";
import { jsonError } from "../../../../../lib/http.js";
import { readDeliveryOtp } from "../../../../../lib/delivery-otp.js";

export const runtime = "nodejs";

const ACTIVE_ORDER_STATUSES = [
  "accepted",
  "preparing",
  "ready",
  "picked_up",
  "out_for_delivery"
];

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data: userData, error: userError } = await supabase.auth.admin.listUsers({
      page: 1,
      perPage: 1000
    });
    if (userError) throw userError;

    const riderUsers = userData.users.filter((user) => user.app_metadata?.role === "rider");
    const riderIds = riderUsers.map((user) => user.id);
    if (!riderIds.length) return Response.json({ riders: [] });

    const deliveredSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const offersSince = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [sessionsResult, activeOrdersResult, deliveredOrdersResult, offersResult] = await Promise.all([
      supabase.from("rider_app_sessions")
        .select("rider_id")
        .in("rider_id", riderIds)
        .gt("last_seen_at", new Date(Date.now() - 90_000).toISOString()),
      supabase.from("orders")
        .select("id,assigned_rider_id,order_number,customer_name,workflow_status,created_at,delivery_otp_ciphertext,delivery_otp_iv,delivery_otp_tag")
        .in("assigned_rider_id", riderIds)
        .in("workflow_status", ACTIVE_ORDER_STATUSES)
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase.from("orders")
        .select("id,assigned_rider_id,order_number,customer_name,workflow_status,created_at,delivered_at")
        .in("assigned_rider_id", riderIds)
        .eq("workflow_status", "delivered")
        .gte("created_at", deliveredSince)
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase.from("rider_order_offers")
        .select("id,rider_id,order_id,state,offered_at,responded_at,rejection_reason")
        .in("rider_id", riderIds)
        .in("state", ["offered", "declined", "timed_out"])
        .gte("offered_at", offersSince)
        .order("offered_at", { ascending: false })
        .limit(1000)
    ]);
    const dataError = sessionsResult.error || activeOrdersResult.error ||
      deliveredOrdersResult.error || offersResult.error;
    if (dataError) throw dataError;

    const offers = offersResult.data || [];
    const offerOrderIds = [...new Set(offers.map((offer) => offer.order_id))];
    let orderById = new Map();
    if (offerOrderIds.length) {
      const { data: offerOrders, error: offerOrdersError } = await supabase.from("orders")
        .select("id,order_number,customer_name")
        .in("id", offerOrderIds);
      if (offerOrdersError) throw offerOrdersError;
      orderById = new Map((offerOrders || []).map((order) => [order.id, order]));
    }

    const riders = new Map(riderUsers.map((user) => [user.id, {
      id: user.id,
      email: user.email,
      online: false,
      orders: [],
      deliveredOrders: [],
      offers: []
    }]));
    for (const session of sessionsResult.data || []) {
      const rider = riders.get(session.rider_id);
      if (rider) rider.online = true;
    }
    for (const order of activeOrdersResult.data || []) {
      const rider = riders.get(order.assigned_rider_id);
      if (!rider) continue;
      rider.orders.push({
        id: order.id,
        orderNumber: order.order_number,
        customerName: order.customer_name,
        status: order.workflow_status,
        createdAt: order.created_at,
        deliveryOtp: order.workflow_status === "out_for_delivery"
          ? readDeliveryOtp(order.id, {
            ciphertext: order.delivery_otp_ciphertext,
            iv: order.delivery_otp_iv,
            tag: order.delivery_otp_tag
          })
          : null
      });
    }
    for (const order of deliveredOrdersResult.data || []) {
      const rider = riders.get(order.assigned_rider_id);
      if (!rider) continue;
      rider.deliveredOrders.push({
        id: order.id,
        orderNumber: order.order_number,
        customerName: order.customer_name,
        status: order.workflow_status,
        createdAt: order.created_at,
        deliveredAt: order.delivered_at
      });
    }
    for (const offer of offers) {
      const rider = riders.get(offer.rider_id);
      const order = orderById.get(offer.order_id);
      if (!rider || !order) continue;
      rider.offers.push({
        id: offer.id,
        orderNumber: order.order_number,
        customerName: order.customer_name,
        state: offer.state,
        offeredAt: offer.offered_at,
        respondedAt: offer.responded_at,
        rejectionReason: offer.rejection_reason
      });
    }

    const result = [...riders.values()].map((rider) => {
      const oneInProgress = rider.orders.length === 1 &&
        rider.orders[0].status === "out_for_delivery";
      return {
        ...rider,
        available: rider.orders.length === 0 || oneInProgress
      };
    }).sort((left, right) => (left.email || "").localeCompare(right.email || ""));

    return Response.json({ riders: result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load rider order status:", error.message);
    return jsonError("Could not load rider orders.", 500);
  }
}

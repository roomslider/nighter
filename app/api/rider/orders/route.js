import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireRole } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import {
  customerNotificationWarning,
  notifyCustomerOrderStatusSafely
} from "../../../../lib/customer-push.js";
import { sendRiderOfferPushes, sendStaffPush } from "../../../../lib/staff-push.js";
import {
  canTransition,
  firstName,
  updateOrderWorkflow,
  workflowStatus
} from "../../../../lib/order-workflow.js";
import { verifyDeliveryOtp } from "../../../../lib/delivery-otp.js";
import { getKitchenLocation } from "../../../../lib/kitchen-location.js";

export const runtime = "nodejs";
const RIDER_REJECTION_REASONS = ["Too far", "Vehicle issue", "Already handling deliveries"];

function distanceMeters(first, second) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const dLatitude = radians(second.latitude - first.latitude);
  const dLongitude = radians(second.longitude - first.longitude);
  const latitude1 = radians(first.latitude);
  const latitude2 = radians(second.latitude);
  const value = Math.sin(dLatitude / 2) ** 2 +
    Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(dLongitude / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

async function dispatchQueuedOffers(supabase) {
  const { data: offers, error } = await supabase.rpc("process_rider_dispatch_queue");
  if (error) throw error;
  await Promise.all((offers || []).map(async (offer) => {
    try {
      await sendStaffPush(supabase, [offer.riderId], {
        title: "Next delivery offer",
        body: `Order ${offer.orderNumber} · accept within 2 minutes`,
        url: "/rider",
        tag: `rider-offer-${offer.offerId}`,
        role: "rider",
        type: "rider_offer",
        offerId: offer.offerId,
        orderId: offer.orderId,
        expiresAt: offer.expiresAt
      });
    } catch (pushError) {
      console.error("Could not notify the rider about the next queued order:", pushError.message);
    }
  }));
}

export async function GET(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data: orders, error } = await supabase
      .from("orders")
      .select("id,order_number,customer_name,delivery_address,delivery_latitude,delivery_longitude,total_inr,payment_method,status,workflow_status,created_at")
      .eq("assigned_rider_id", access.user.id)
      .in("workflow_status", ["accepted", "preparing", "ready", "picked_up", "out_for_delivery"])
      .order("created_at", { ascending: true })
      .limit(50);
    if (error) throw error;

    const hasDeliveryInProgress = orders.some((order) => workflowStatus(order) === "out_for_delivery");
    const { data: offers, error: offersError } = await supabase
      .from("rider_order_offers")
      .select("id,order_id,offered_at,expires_at,attempt,rejection_reason")
      .eq("rider_id", access.user.id)
      .eq("state", "offered")
      .gt("expires_at", new Date().toISOString())
      .order("offered_at", { ascending: false });
    if (offersError) throw offersError;
    const { data: history, error: historyError } = await supabase
      .from("orders")
      .select("id,order_number,rider_earning_inr,rider_payout_status,rider_paid_at,created_at")
      .eq("assigned_rider_id", access.user.id)
      .eq("workflow_status", "delivered")
      .order("created_at", { ascending: false })
      .limit(100);
    if (historyError) throw historyError;
    const offerOrderIds = (offers || []).map((offer) => offer.order_id);
    let orderById = new Map();
    if (offerOrderIds.length) {
      const { data: offerOrders, error: offerOrderError } = await supabase
        .from("orders")
        .select("id,order_number,customer_name,delivery_address,total_inr,payment_method")
        .in("id", offerOrderIds)
        .in("workflow_status", ["accepted", "preparing", "ready"]);
      if (offerOrderError) throw offerOrderError;
      orderById = new Map((offerOrders || []).map((order) => [order.id, order]));
    }

    const locationsByOrder = new Map();
    const activeDeliveryIds = orders.filter((order) => workflowStatus(order) === "out_for_delivery").map((order) => order.id);
    if (activeDeliveryIds.length) {
      const { data: locations, error: locationError } = await supabase
        .from("rider_locations")
        .select("order_id,latitude,longitude,updated_at")
        .in("order_id", activeDeliveryIds);
      if (locationError) throw locationError;
      for (const location of locations) locationsByOrder.set(location.order_id, location);
    }
    const { data: presence, error: presenceError } = await supabase
      .from("rider_presence")
      .select("latitude,longitude,updated_at,online")
      .eq("rider_id", access.user.id)
      .maybeSingle();
    if (presenceError) throw presenceError;
    const freshPresence = presence?.online &&
      Date.now() - new Date(presence.updated_at).getTime() < 120_000 &&
      Number.isFinite(presence.latitude) && Number.isFinite(presence.longitude);
    const kitchen = await getKitchenLocation(supabase);

    return Response.json({
      orders: orders.map((order) => ({
        id: order.id,
        order_number: order.order_number,
        customer_first_name: firstName(order.customer_name),
        delivery_address: order.delivery_address,
        delivery_latitude: order.delivery_latitude,
        delivery_longitude: order.delivery_longitude,
        total_inr: order.total_inr,
        payment_method: order.payment_method,
        status: workflowStatus(order),
        queuedBehindDelivery: hasDeliveryInProgress &&
          workflowStatus(order) !== "out_for_delivery" &&
          ["accepted", "preparing", "ready"].includes(workflowStatus(order)),
        created_at: order.created_at,
        rider_location: locationsByOrder.get(order.id) || null,
        kitchen,
        rider_presence: freshPresence ? {
          latitude: presence.latitude,
          longitude: presence.longitude,
          updated_at: presence.updated_at
        } : null
      })),
      offers: (offers || []).flatMap((offer) => {
        const order = orderById.get(offer.order_id);
        return order ? [{
          id: offer.id,
          offered_at: offer.offered_at,
          expires_at: offer.expires_at,
          attempt: offer.attempt,
          rejection_reason: offer.rejection_reason,
          order: {
            id: order.id,
            order_number: order.order_number,
            customer_first_name: firstName(order.customer_name),
            delivery_address: order.delivery_address,
            total_inr: order.total_inr,
            payment_method: order.payment_method
          }
        }] : [];
      }),
      history: (history || []).map((order) => ({
        id: order.id,
        order_number: order.order_number,
        earning_inr: order.rider_earning_inr,
        payout_status: order.rider_payout_status,
        paid_at: order.rider_paid_at,
        created_at: order.created_at
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load rider orders:", error.message);
    return jsonError("Could not load assigned deliveries.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.offerId === "string" && ["accept", "decline"].includes(input.decision)) {
    const rejectionReason = typeof input.rejectionReason === "string" ? input.rejectionReason : "";
    if (input.decision === "decline" && !RIDER_REJECTION_REASONS.includes(rejectionReason)) {
      return jsonError("Choose a predefined reason before declining.", 400);
    }
    try {
      const supabase = getSupabaseAdmin();
      if (input.decision === "decline") {
        const { data: savedOffer, error: rejectionError } = await supabase
          .from("rider_order_offers")
          .update({ rejection_reason: rejectionReason })
          .eq("id", input.offerId)
          .eq("rider_id", access.user.id)
          .eq("state", "offered")
          .select("id")
          .maybeSingle();
        if (rejectionError) throw rejectionError;
        if (!savedOffer) return jsonError("This delivery offer is no longer available.", 409);
      }
      const { data, error } = await supabase.rpc("respond_to_rider_offer", {
        p_offer_id: input.offerId,
        p_rider_id: access.user.id,
        p_accept: input.decision === "accept"
      });
      if (error) throw error;
      await sendRiderOfferPushes(supabase, data?.next);
      let customerNotification;
      if (data?.status === "accepted" && typeof data.orderId === "string") {
        try {
          const { data: assignedOrder, error: assignedOrderError } = await supabase
            .from("orders")
            .select("customer_id,order_number")
            .eq("id", data.orderId)
            .maybeSingle();
          if (assignedOrderError) throw assignedOrderError;
          if (assignedOrder) {
            const { error: eventError } = await supabase.from("order_status_events").insert({
              order_id: data.orderId,
              status: "rider_assigned",
              note: "A delivery rider accepted the order."
            });
            if (eventError) console.error("Could not record rider assignment update:", eventError.message);
            customerNotification = await notifyCustomerOrderStatusSafely(
              supabase,
              assignedOrder.customer_id,
              assignedOrder.order_number,
              "rider_assigned"
            );
          }
        } catch (notificationError) {
          console.error("Could not notify the customer about rider assignment:", notificationError.message);
        }
      }
      if (["accepted", "declined"].includes(data?.status)) {
        return Response.json({
          result: data,
          ...(customerNotification ? { customerNotification } : {})
        });
      }
      const message = data?.status === "rider_unavailable"
        ? "Your location is no longer fresh; the order was offered to the next rider."
        : data?.status === "rider_busy"
          ? "You already have a next order queued; this offer went to another rider."
          : data?.status === "expired"
            ? "This delivery offer expired; the order is being reassigned."
            : "This delivery offer is no longer available.";
      return jsonError(message, 409);
    } catch (error) {
      console.error("Could not respond to rider offer:", error.message);
      return jsonError("Could not respond to this delivery offer.", 500);
    }
  }
  if (typeof input?.orderId !== "string" || !["picked_up", "out_for_delivery", "delivered"].includes(input.status)) {
    return jsonError("Order ID or delivery status is invalid.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: current, error: currentError } = await supabase
      .from("orders")
      .select("id,order_number,customer_id,status,workflow_status,delivery_latitude,delivery_longitude,rider_earning_inr,payment_method,cod_cash_status,delivery_otp_hash,delivery_otp_attempts")
      .eq("id", input.orderId)
      .eq("assigned_rider_id", access.user.id)
      .maybeSingle();
    if (currentError) throw currentError;
    if (!current) return jsonError("Assigned order not found.", 404);
    const currentStatus = workflowStatus(current);
    if (!canTransition(currentStatus, input.status)) {
      return jsonError(`An order cannot move from ${currentStatus} to ${input.status}.`, 409);
    }
    if (input.status === "out_for_delivery" &&
        (!Number.isFinite(current.delivery_latitude) || !Number.isFinite(current.delivery_longitude))) {
      return jsonError("This order does not have a delivery pin.", 409);
    }
    if (input.status === "picked_up") {
      const { data: activeDelivery, error: activeDeliveryError } = await supabase
        .from("orders")
        .select("id")
        .eq("assigned_rider_id", access.user.id)
        .neq("id", input.orderId)
        .in("workflow_status", ["picked_up", "out_for_delivery"])
        .limit(1)
        .maybeSingle();
      if (activeDeliveryError) throw activeDeliveryError;
      if (activeDelivery) {
        return jsonError("Complete your current delivery before picking up the next order.", 409);
      }

      const { data: presence, error: presenceError } = await supabase
        .from("rider_presence")
        .select("online,latitude,longitude,updated_at")
        .eq("rider_id", access.user.id)
        .maybeSingle();
      if (presenceError) throw presenceError;
      if (!presence?.online || Date.now() - new Date(presence.updated_at).getTime() > 90_000 ||
          !Number.isFinite(presence.latitude) || !Number.isFinite(presence.longitude)) {
        return jsonError("Turn on location sharing to confirm pickup at the kitchen.", 409);
      }
      const kitchen = await getKitchenLocation(supabase);
      if (distanceMeters(
        { latitude: presence.latitude, longitude: presence.longitude },
        kitchen
      ) > 100) {
        return jsonError("Pickup can be confirmed only within 100 metres of the kitchen.", 409);
      }
    }

    let fields = {};
    if (input.status === "delivered") {
      if (input.cashReceived !== true) return jsonError("Confirm that cash was received before completing delivery.", 400);
      if (!verifyDeliveryOtp(input.orderId, input.deliveryOtp, current.delivery_otp_hash)) {
        const attempts = Number(current.delivery_otp_attempts || 0);
        if (attempts >= 5) return jsonError("Delivery OTP is locked after five incorrect attempts.", 429);
        const { data: attemptUpdate, error: attemptError } = await supabase
          .from("orders")
          .update({ delivery_otp_attempts: attempts + 1 })
          .eq("id", input.orderId)
          .eq("delivery_otp_attempts", attempts)
          .lt("delivery_otp_attempts", 5)
          .select("id")
          .maybeSingle();
        if (attemptError) throw attemptError;
        if (!attemptUpdate) return jsonError("Delivery OTP attempts are exhausted; ask admin for assistance.", 429);
        return jsonError("The delivery OTP is incorrect.", 400);
      }
      const { data: location, error: locationError } = await supabase
        .from("rider_locations")
        .select("latitude,longitude,updated_at")
        .eq("order_id", input.orderId)
        .maybeSingle();
      if (locationError) throw locationError;
      if (!location || Date.now() - new Date(location.updated_at).getTime() > 60_000) {
        return jsonError("A fresh rider location is required to complete delivery.", 409);
      }
      const distance = distanceMeters(
        { latitude: location.latitude, longitude: location.longitude },
        { latitude: current.delivery_latitude, longitude: current.delivery_longitude }
      );
      if (distance > 100) return jsonError("Delivery can be completed only within 100 metres of the customer.", 409);
      fields = {
        rider_earning_inr: current.rider_earning_inr ?? 0,
        rider_payout_status: "pending",
        delivery_otp_verified_at: new Date().toISOString(),
        cod_cash_status: "received_by_rider"
      };
    }

    const order = await updateOrderWorkflow(supabase, current, input.status, {
      expectedAssignedRiderId: access.user.id,
      fields,
      note: input.status === "delivered"
        ? "Rider marked delivery complete."
        : input.status === "out_for_delivery"
          ? "Rider started delivery."
          : "Rider picked up the order."
    });
    if (!order) return jsonError("Order status changed; reload and try again.", 409);
    if (["delivered", "out_for_delivery"].includes(input.status)) {
      try {
        await dispatchQueuedOffers(supabase);
      } catch (dispatchError) {
        console.error("Could not refresh queued rider offers:", dispatchError.message);
      }
    }
    const customerNotification = await notifyCustomerOrderStatusSafely(
      supabase,
      current.customer_id,
      current.order_number,
      input.status
    );
    return Response.json({
      order,
      customerNotification,
      notificationWarning: customerNotificationWarning(customerNotification)
    });
  } catch (error) {
    console.error("Could not update rider delivery:", error.message);
    return jsonError("Could not update this delivery.", 500);
  }
}

import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import {
  customerNotificationWarning,
  notifyCustomerOrderStatusSafely
} from "../../../../lib/customer-push.js";
import { sendStaffPush } from "../../../../lib/staff-push.js";
import { readDeliveryOtp } from "../../../../lib/delivery-otp.js";
import {
  ORDER_TRANSITIONS,
  canTransition,
  RIDER_EARNING_INR,
  updateOrderWorkflow,
  workflowStatus
} from "../../../../lib/order-workflow.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Order storage is not configured.", 503);
  }

  const status = new URL(request.url).searchParams.get("status");
  const closedStatuses = ["delivered", "rejected", "cancelled"];
  const historyOffset = Number(new URL(request.url).searchParams.get("offset") || 0);
  if (status === "history" && (!Number.isSafeInteger(historyOffset) || historyOffset < 0)) {
    return jsonError("Order history offset is invalid.", 400);
  }
  let query = supabase.from("orders")
    .select("id,order_number,customer_id,customer_name,customer_phone,delivery_address,delivery_latitude,delivery_longitude,delivery_notes,items,subtotal_inr,gross_subtotal_inr,base_subtotal_inr,markup_inr,commission_inr,kitchen_earning_inr,platform_earning_inr,discount_inr,coupon_code,delivery_fee_inr,total_inr,payment_method,payment_status,status,workflow_status,rejection_reason,refund_status,refund_reference,refund_note,refund_updated_at,cod_cash_status,cod_cash_received_at,kitchen_settlement_status,kitchen_settled_at,rider_earning_inr,rider_payout_status,rider_paid_at,assigned_rider_id,rider_assignment_mode,estimated_ready_at,delivery_otp_ciphertext,delivery_otp_iv,delivery_otp_tag,created_at,delivered_at")
    .order("created_at", { ascending: false });
  if (status === "active") {
    query = query.not("workflow_status", "in", `("${closedStatuses.join('","')}")`).limit(100);
  } else if (status === "history") {
    query = query.in("workflow_status", closedStatuses).range(historyOffset, historyOffset + 100);
  } else if (status) {
    if (!Object.hasOwn(ORDER_TRANSITIONS, status)) {
      return jsonError("Unknown order status.", 400);
    }
    query = query.eq("workflow_status", status).limit(100);
  } else {
    query = query.limit(100);
  }
  const { data, error } = await query;
  if (error) {
    console.error("Could not load admin orders:", error.message);
    if (error.code === "42703" && error.message.includes("rider_assignment_mode")) {
      return jsonError("The admin database schema is outdated. Run supabase/schema.sql in the Supabase SQL Editor.", 503);
    }
    return jsonError("Could not load orders.", 500);
  }

  const hasMoreHistory = status === "history" && data.length > 100;
  const visibleOrders = hasMoreHistory ? data.slice(0, 100) : data;
  const pendingRiderIds = new Map();
  if (visibleOrders.length && status !== "history") {
    const { data: offers, error: offersError } = await supabase
      .from("rider_order_offers")
      .select("order_id,rider_id")
      .in("order_id", visibleOrders.map((order) => order.id))
      .eq("state", "offered")
      .gt("expires_at", new Date().toISOString());
    if (offersError) {
      console.error("Could not load pending rider offers:", offersError.message);
      return jsonError("Could not load pending rider assignments.", 500);
    }
    for (const offer of offers || []) pendingRiderIds.set(offer.order_id, offer.rider_id);
  }

  return Response.json({
    orders: visibleOrders.map((order) => {
      const { delivery_otp_ciphertext, delivery_otp_iv, delivery_otp_tag, ...safeOrder } = order;
      const status = workflowStatus(order);
      return {
        ...safeOrder,
        deliveryOtp: status === "out_for_delivery" ? readDeliveryOtp(order.id, {
          ciphertext: delivery_otp_ciphertext,
          iv: delivery_otp_iv,
          tag: delivery_otp_tag
        }) : null,
        status,
        pending_rider_id: pendingRiderIds.get(order.id) || null
      };
    }),
    ...(status === "history" ? { hasMore: hasMoreHistory } : {})
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.orderId !== "string") return jsonError("Order ID is required.", 400);

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Order storage is not configured.", 503);
  }

  if (Object.hasOwn(input, "refundAction")) {
    const action = input.refundAction;
    const reference = typeof input.reference === "string" ? input.reference.trim() : "";
    const note = typeof input.note === "string" ? input.note.trim() : "";
    if (!["processed", "failed"].includes(action)) return jsonError("Refund action is invalid.", 400);
    if (action === "processed" && (reference.length < 2 || reference.length > 120)) {
      return jsonError("Enter the payment provider's refund reference.", 400);
    }
    if (action === "failed" && (note.length < 3 || note.length > 300)) {
      return jsonError("Enter a reason for the failed refund.", 400);
    }

    const { data: current, error: currentError } = await supabase
      .from("orders")
      .select("id,payment_status,refund_status")
      .eq("id", input.orderId)
      .maybeSingle();
    if (currentError) return jsonError("Could not load refund status.", 500);
    if (!current) return jsonError("Order not found.", 404);
    if (current.payment_status !== "paid" || current.refund_status !== "pending") {
      return jsonError("Only a paid order with a pending refund can be updated.", 409);
    }

    const { data: updated, error } = await supabase
      .from("orders")
      .update({
        refund_status: action,
        refund_reference: action === "processed" ? reference : null,
        refund_note: note,
        refund_updated_at: new Date().toISOString(),
        refund_updated_by: access.user.id
      })
      .eq("id", input.orderId)
      .eq("refund_status", "pending")
      .select("id,refund_status,refund_reference,refund_note,refund_updated_at")
      .maybeSingle();
    if (error) {
      console.error("Could not update refund status:", error.message);
      return jsonError("Could not update refund status.", 500);
    }
    if (!updated) return jsonError("Refund status changed; reload and try again.", 409);
    return Response.json({ order: updated });
  }

  if (Object.hasOwn(input, "settlementAction")) {
    const action = input.settlementAction;
    if (!["cash_received", "kitchen_settled"].includes(action)) {
      return jsonError("Settlement action is invalid.", 400);
    }
    const { data: current, error: currentError } = await supabase
      .from("orders")
      .select("id,payment_method,payment_status,status,workflow_status,cod_cash_status,kitchen_settlement_status")
      .eq("id", input.orderId)
      .maybeSingle();
    if (currentError) return jsonError("Could not load settlement status.", 500);
    if (!current) return jsonError("Order not found.", 404);
    if (workflowStatus(current) !== "delivered") {
      return jsonError("Settlement is available after delivery.", 409);
    }

    const now = new Date().toISOString();
    let update;
    if (action === "cash_received") {
      if (current.payment_method !== "cod") return jsonError("Cash handover applies only to COD orders.", 409);
      if (current.cod_cash_status !== null && current.cod_cash_status !== "pending_rider") {
        return jsonError("COD cash has already been received or is not awaiting handover.", 409);
      }
      update = supabase.from("orders").update({
        cod_cash_status: "received_by_admin",
        cod_cash_received_at: now,
        cod_cash_received_by: access.user.id,
        updated_at: now
      });
      if (current.cod_cash_status === null) update = update.is("cod_cash_status", null);
      else update = update.eq("cod_cash_status", "pending_rider");
    } else {
      if (current.kitchen_settlement_status === "settled") {
        return jsonError("Kitchen settlement has already been recorded.", 409);
      }
      if (current.payment_method === "cod" && current.cod_cash_status !== "received_by_admin") {
        return jsonError("Confirm COD cash receipt before settling it to the kitchen.", 409);
      }
      if (current.payment_method === "razorpay" && current.payment_status !== "paid") {
        return jsonError("Online payment must be confirmed before kitchen settlement.", 409);
      }
      if (current.payment_method === "cod" && current.payment_status !== "not_required") {
        return jsonError("COD payment status is not eligible for settlement.", 409);
      }
      update = supabase.from("orders").update({
        kitchen_settlement_status: "settled",
        kitchen_settled_at: now,
        kitchen_settled_by: access.user.id,
        updated_at: now
      });
      if (current.kitchen_settlement_status === null) update = update.is("kitchen_settlement_status", null);
      else update = update.eq("kitchen_settlement_status", "pending");
    }

    const { data: updated, error } = await update
      .eq("id", input.orderId)
      .select("id,cod_cash_status,cod_cash_received_at,kitchen_settlement_status,kitchen_settled_at")
      .maybeSingle();
    if (error) {
      console.error("Could not update payment settlement:", error.message);
      return jsonError("Could not update settlement status.", 500);
    }
    if (!updated) return jsonError("Settlement status changed; reload and try again.", 409);
    return Response.json({ order: updated });
  }

  if (Object.hasOwn(input, "riderPayoutAction")) {
    if (input.riderPayoutAction !== "mark_paid") return jsonError("Rider payout action is invalid.", 400);
    const { data: current, error: currentError } = await supabase
      .from("orders")
      .select("id,assigned_rider_id,workflow_status,status,rider_earning_inr,rider_payout_status")
      .eq("id", input.orderId)
      .maybeSingle();
    if (currentError) return jsonError("Could not load rider payout status.", 500);
    if (!current) return jsonError("Order not found.", 404);
    if (workflowStatus(current) !== "delivered" || !current.assigned_rider_id) {
      return jsonError("Rider payout is available for delivered orders with an assigned rider.", 409);
    }
    if (current.rider_payout_status === "paid") {
      return jsonError("Rider payout has already been recorded.", 409);
    }
    let payoutUpdate = supabase
      .from("orders")
      .update({
        rider_earning_inr: current.rider_earning_inr ?? RIDER_EARNING_INR,
        rider_payout_status: "paid",
        rider_paid_at: new Date().toISOString(),
        rider_paid_by: access.user.id
      })
      .eq("id", input.orderId)
      .eq("assigned_rider_id", current.assigned_rider_id)
      .eq("workflow_status", "delivered");
    if (current.rider_payout_status === null) payoutUpdate = payoutUpdate.is("rider_payout_status", null);
    else payoutUpdate = payoutUpdate.eq("rider_payout_status", "pending");
    const { data: updated, error } = await payoutUpdate
      .select("id,rider_earning_inr,rider_payout_status,rider_paid_at")
      .maybeSingle();
    if (error) {
      console.error("Could not record rider payout:", error.message);
      return jsonError("Could not record rider payout.", 500);
    }
    if (!updated) return jsonError("Rider payout changed; reload and try again.", 409);
    return Response.json({ order: updated });
  }

  if (Object.hasOwn(input, "riderId")) {
    if (input.riderId !== null && typeof input.riderId !== "string") {
      return jsonError("Rider ID must be an account ID or null.", 400);
    }
    if (input.riderId) {
      const { data: rider, error: riderError } = await supabase.auth.admin.getUserById(input.riderId);
      if (riderError || rider.user?.app_metadata?.role !== "rider") {
        return jsonError("Choose an account with the rider role.", 400);
      }
      if (input.riderId) {
        const { data: current, error: currentError } = await supabase
          .from("orders")
          .select("workflow_status,status")
          .eq("id", input.orderId)
          .maybeSingle();
        if (currentError) return jsonError("Could not validate the order for rider assignment.", 500);
        if (!current || ["rejected", "cancelled", "delivered"].includes(workflowStatus(current))) {
          return jsonError("A rider cannot be assigned to a closed order.", 409);
        }
      }
    }
    const { data: assignment, error: assignmentError } = await supabase.rpc("assign_order_rider", {
      p_order_id: input.orderId,
      p_rider_id: input.riderId
    });
    if (assignmentError) {
      console.error("Could not assign a rider:", assignmentError.message);
      return jsonError("Could not assign the rider.", 500);
    }
    if (assignment?.status === "not_assignable") {
      return jsonError("Riders can be assigned after the kitchen accepts the order.", 409);
    }
    if (assignment?.status === "rider_busy") return jsonError("That rider already has an active delivery or offer.", 409);
    if (assignment?.status === "rider_unavailable") {
      return jsonError("Choose a rider who is online with a fresh location.", 409);
    }
    if (!["offered", "cleared"].includes(assignment?.status)) {
      return jsonError("Could not assign the rider.", 500);
    }

    let dispatch = assignment;
    if (assignment.status === "offered") {
      try {
        await sendStaffPush(supabase, [assignment.riderId], {
          title: "New delivery offer",
          body: `Order ${assignment.orderNumber} · accept within 2 minutes`,
          url: "/rider",
          tag: `rider-offer-${assignment.offerId}`,
          role: "rider",
          type: "rider_offer",
          offerId: assignment.offerId,
          orderId: assignment.orderId,
          expiresAt: assignment.expiresAt
        });
      } catch (pushError) {
        console.error("Could not notify the manually assigned rider:", pushError.message);
      }
    } else {
      const { data, error } = await supabase.rpc("dispatch_next_rider", {
        p_order_id: input.orderId
      });
      if (error) {
        console.error("Could not start automatic dispatch after clearing assignment:", error.message);
        dispatch = { status: "queued" };
      } else {
        dispatch = data;
        if (data?.status === "offered") {
          try {
            await sendStaffPush(supabase, [data.riderId], {
              title: "New delivery offer",
              body: `Order ${data.orderNumber} · accept within 2 minutes`,
              url: "/rider",
              tag: `rider-offer-${data.offerId}`,
              role: "rider",
              type: "rider_offer",
              offerId: data.offerId,
              orderId: data.orderId,
              expiresAt: data.expiresAt
            });
          } catch (pushError) {
            console.error("Could not notify the next rider:", pushError.message);
          }
        }
      }
    }

    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id,order_number,assigned_rider_id,workflow_status")
      .eq("id", input.orderId)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order) return jsonError("Order not found.", 404);
    return Response.json({ order, dispatch });
  }

  if (typeof input.status !== "string" ||
      !["accepted", "rejected", "preparing", "ready", "picked_up", "out_for_delivery", "delivered"].includes(input.status)) {
    return jsonError("Order status is invalid.", 400);
  }
  const rejectionReason = typeof input.rejectionReason === "string" ? input.rejectionReason.trim().slice(0, 300) : "";
  if (input.status === "rejected" && rejectionReason.length < 3) {
    return jsonError("Enter a rejection reason.", 400);
  }
  const prepMinutes = Number(input.prepMinutes);
  if (input.status === "accepted" && ![5, 10, 15, 17].includes(prepMinutes)) {
    return jsonError("Choose a preparation estimate of 5, 10, 15, or 17 minutes.", 400);
  }

  const { data: current, error: currentError } = await supabase
    .from("orders")
    .select("id,order_number,customer_id,status,workflow_status,payment_status,payment_method,cod_cash_status,assigned_rider_id")
    .eq("id", input.orderId)
    .maybeSingle();
  if (currentError) {
    console.error("Could not load order before status update:", currentError.message);
    return jsonError("Could not update order status.", 500);
  }
  if (!current) return jsonError("Order not found.", 404);
  const currentStatus = workflowStatus(current);
  if (!canTransition(currentStatus, input.status)) {
    return jsonError(`An order cannot move from ${currentStatus} to ${input.status}.`, 409);
  }
  const isRiderTransition = ["picked_up", "out_for_delivery", "delivered"].includes(input.status);
  if (isRiderTransition && !current.assigned_rider_id) {
    return jsonError("Assign a rider before changing delivery status.", 409);
  }
  const overrideReason = typeof input.overrideReason === "string"
    ? input.overrideReason.trim().slice(0, 300)
    : "";
  if (input.status === "delivered" && (input.adminOverride !== true || overrideReason.length < 3)) {
    return jsonError("Enter a reason for the admin delivery override.", 400);
  }

  const fields = {};
  let note = typeof input.note === "string" ? input.note.trim().slice(0, 300) : "";
  if (input.status === "rejected") {
    fields.rejection_reason = rejectionReason;
    fields.refund_status = current.payment_status === "paid" ? "pending" : "none";
    fields.assigned_rider_id = null;
    note = rejectionReason;
  }
  if (input.status === "accepted") {
    fields.estimated_ready_at = new Date(Date.now() + prepMinutes * 60_000).toISOString();
    fields.preparation_alerted_at = null;
    note = `Admin accepted; estimated preparation time ${prepMinutes} minutes.`;
  }
  if (input.status === "preparing") note = "Admin updated order to preparing.";
  if (input.status === "ready") note = "Admin marked the order ready for pickup.";
  if (input.status === "picked_up") note = "Admin confirmed the order was picked up by its assigned rider.";
  if (input.status === "out_for_delivery") note = "Admin started delivery for the assigned rider.";
  if (input.status === "delivered") {
    fields.delivery_otp_override_reason = overrideReason;
    fields.delivery_otp_override_by = access.user.id;
    if (current.payment_method === "cod" && input.cashReceived === true) {
      fields.cod_cash_status = "received_by_rider";
    }
    fields.rider_earning_inr = RIDER_EARNING_INR;
    fields.rider_payout_status = "pending";
    note = `Admin completed delivery without rider OTP/GPS verification: ${overrideReason}`;
  }
  let order;
  try {
    order = await updateOrderWorkflow(supabase, current, input.status, { fields, note });
  } catch (error) {
    if (error.code === "23505" && error.constraint === "orders_one_active_order_per_rider_idx") {
      return jsonError("That rider already has an active delivery. Reassign before accepting this order.", 409);
    }
    console.error("Could not update admin order:", error.message);
    return jsonError("Could not update order status.", 500);
  }
  if (!order) return jsonError("Order status changed; reload and try again.", 409);

  let dispatch = null;
  if (input.status === "ready") {
    try {
      const { data, error } = await supabase.rpc("dispatch_next_rider", {
        p_order_id: input.orderId
      });
      if (error) throw error;
      dispatch = data;
      if (data?.status === "offered") {
        await sendStaffPush(supabase, [data.riderId], {
          title: "New delivery offer",
          body: `Order ${data.orderNumber} · accept within 60 seconds`,
          url: "/rider",
          tag: `rider-offer-${data.offerId}`,
          role: "rider",
          type: "rider_offer",
          offerId: data.offerId,
          orderId: data.orderId,
          expiresAt: data.expiresAt
        });
      }
    } catch (dispatchError) {
      console.error("Could not start rider dispatch:", dispatchError.message);
      dispatch = { status: "queued" };
    }
  }
  if (input.status === "delivered") {
    try {
      const { data: queuedOffers, error: queueError } = await supabase.rpc("process_rider_dispatch_queue");
      if (queueError) throw queueError;
      dispatch = { status: "processed" };
      await Promise.all((queuedOffers || []).map(async (offer) => {
        try {
          await sendStaffPush(supabase, [offer.riderId], {
            title: "New delivery offer",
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
          console.error("Could not notify a rider about the next queued order:", pushError.message);
        }
      }));
    } catch (dispatchError) {
      console.error("Could not dispatch queued orders after admin completion:", dispatchError.message);
      dispatch = { status: "queued" };
    }
  }
  const customerNotification = await notifyCustomerOrderStatusSafely(
    supabase,
    current.customer_id,
    current.order_number,
    input.status,
    input.status === "accepted" ? { prepMinutes } : undefined
  );
  return Response.json({
    order,
    dispatch,
    customerNotification,
    notificationWarning: customerNotificationWarning(customerNotification)
  });
}

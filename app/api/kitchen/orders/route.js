import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireRole } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import {
  customerNotificationWarning,
  notifyCustomerOrderStatusSafely
} from "../../../../lib/customer-push.js";
import { sendStaffPush } from "../../../../lib/staff-push.js";
import { canTransition, firstName, updateOrderWorkflow, workflowStatus } from "../../../../lib/order-workflow.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireRole(request, ["kitchen"]);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("orders")
      .select("id,order_number,customer_name,delivery_notes,items,status,workflow_status,created_at")
      .in("workflow_status", ["placed", "accepted", "preparing", "ready"])
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) throw error;
    const orders = data.map((order) => ({
      id: order.id,
      order_number: order.order_number,
      customer_first_name: firstName(order.customer_name),
      items: order.items,
      notes: order.delivery_notes,
      status: workflowStatus(order),
      created_at: order.created_at
    }));
    return Response.json({ orders }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load kitchen orders:", error.message);
    return jsonError("Could not load kitchen orders.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireRole(request, ["kitchen"]);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.orderId !== "string" || !["accepted", "rejected", "preparing", "ready"].includes(input.status)) {
    return jsonError("Order ID or kitchen status is invalid.", 400);
  }
  const rejectionReason = typeof input.rejectionReason === "string" ? input.rejectionReason.trim().slice(0, 300) : "";
  if (input.status === "rejected" && rejectionReason.length < 3) {
    return jsonError("Enter a rejection reason.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: current, error: currentError } = await supabase
      .from("orders")
      .select("id,order_number,customer_id,status,workflow_status,payment_status")
      .eq("id", input.orderId)
      .maybeSingle();
    if (currentError) throw currentError;
    if (!current) return jsonError("Order not found.", 404);
    const currentStatus = workflowStatus(current);
    if (!canTransition(currentStatus, input.status) ||
        (input.status !== "accepted" && input.status !== "rejected" &&
          !["accepted", "preparing"].includes(currentStatus))) {
      return jsonError(`An order cannot move from ${currentStatus} to ${input.status}.`, 409);
    }

    const fields = input.status === "rejected" ? {
      rejection_reason: rejectionReason,
      refund_status: current.payment_status === "paid" ? "pending" : "none",
      assigned_rider_id: null
    } : {};
    const order = await updateOrderWorkflow(supabase, current, input.status, {
      fields,
      note: input.status === "rejected" ? rejectionReason : "Kitchen updated order."
    });
    if (!order) return jsonError("Order status changed; reload and try again.", 409);
    let dispatch = null;
    if (input.status === "accepted") {
      try {
        const { data, error } = await supabase.rpc("dispatch_next_rider", { p_order_id: input.orderId });
        if (error) throw error;
        dispatch = data;
        if (data?.status === "offered") {
          try {
            await sendStaffPush(supabase, [data.riderId], {
              title: "New delivery offer",
              body: `Order ${data.orderNumber} · accept within 60 seconds`,
              url: "/rider",
              tag: `rider-offer-${data.offerId}`
            });
          } catch (pushError) {
            console.error("Could not notify the assigned rider:", pushError.message);
          }
        }
      } catch (dispatchError) {
        console.error("Could not start rider dispatch:", dispatchError.message);
        dispatch = { status: "queued" };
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
      dispatch,
      customerNotification,
      notificationWarning: customerNotificationWarning(customerNotification)
    });
  } catch (error) {
    console.error("Could not update kitchen order:", error.message);
    if (error.code === "23505" && error.constraint === "orders_one_active_order_per_rider_idx") {
      return jsonError("That rider already has an active delivery. Ask admin to reassign the order.", 409);
    }
    return jsonError("Could not update this order.", 500);
  }
}

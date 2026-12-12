import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireRole } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import {
  customerNotificationWarning,
  notifyCustomerOrderStatusSafely
} from "../../../../lib/customer-push.js";
import { sendStaffPush, staffUserIds } from "../../../../lib/staff-push.js";
import { canTransition, firstName, updateOrderWorkflow, workflowStatus } from "../../../../lib/order-workflow.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireRole(request, ["kitchen"]);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("orders")
      .select("id,order_number,customer_name,delivery_notes,items,status,workflow_status,estimated_ready_at,created_at")
      .in("workflow_status", ["placed", "accepted", "preparing", "ready"])
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) throw error;
    const indiaToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const [year, month, day] = indiaToday.split("-").map(Number);
    const start = new Date(Date.UTC(year, month - 1, day) - 330 * 60_000).toISOString();
    const end = new Date(Date.UTC(year, month - 1, day + 1) - 330 * 60_000).toISOString();
    const { data: dailyOrders, error: dailyError } = await supabase
      .from("orders")
      .select("base_subtotal_inr,kitchen_earning_inr")
      .gte("created_at", start)
      .lt("created_at", end)
      .not("workflow_status", "in", '("rejected","cancelled")');
    if (dailyError) throw dailyError;
    const orders = data.map((order) => ({
      id: order.id,
      order_number: order.order_number,
      customer_first_name: firstName(order.customer_name),
      items: (Array.isArray(order.items) ? order.items : []).map((item) => ({
        menu_item_id: item.menu_item_id,
        name: item.name,
        quantity: item.quantity,
        addons: item.addons || []
      })),
      notes: order.delivery_notes,
      status: workflowStatus(order),
      estimated_ready_at: order.estimated_ready_at,
      created_at: order.created_at
    }));
    const daily = (dailyOrders || []).reduce((result, order) => ({
      salesInr: result.salesInr + Number(order.base_subtotal_inr || 0),
      netEarningsInr: result.netEarningsInr + Number(order.kitchen_earning_inr || 0)
    }), { salesInr: 0, netEarningsInr: 0 });
    return Response.json({ orders, daily }, { headers: { "Cache-Control": "no-store" } });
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
  const rejectionReasons = ["Item unavailable", "Kitchen at capacity", "Restaurant closing soon"];
  if (input.status === "rejected" && !rejectionReasons.includes(rejectionReason)) {
    return jsonError("Enter a rejection reason.", 400);
  }
  const prepMinutes = Number(input.prepMinutes);
  if (input.status === "accepted" && ![5, 10, 15, 17].includes(prepMinutes)) {
    return jsonError("Choose a preparation estimate of 5, 10, 15, or 17 minutes.", 400);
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
    } : input.status === "accepted" ? {
      kitchen_accepted_at: new Date().toISOString(),
      estimated_ready_at: new Date(Date.now() + prepMinutes * 60_000).toISOString(),
      preparation_alerted_at: null
    } : {};
    const order = await updateOrderWorkflow(supabase, current, input.status, {
      fields,
      note: input.status === "rejected"
        ? rejectionReason
        : input.status === "accepted"
          ? `Kitchen accepted; estimated preparation time ${prepMinutes} minutes.`
          : "Kitchen updated order."
    });
    if (!order) return jsonError("Order status changed; reload and try again.", 409);
    if (input.status === "rejected") {
      try {
        await sendStaffPush(supabase, await staffUserIds(supabase, "admin"), {
          title: "Kitchen rejected an order",
          body: `${current.order_number}: ${rejectionReason}`,
          url: "/admin",
          tag: `kitchen-rejection-${input.orderId}`
        });
      } catch (pushError) {
        console.error("Could not notify admins about a kitchen rejection:", pushError.message);
      }
    }
    let dispatch = null;
    if (input.status === "ready") {
      try {
        const { data, error } = await supabase.rpc("dispatch_next_rider", { p_order_id: input.orderId });
        if (error) throw error;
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
              orderId: input.orderId,
              expiresAt: data.expiresAt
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
      input.status,
      input.status === "accepted" ? { prepMinutes } : undefined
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

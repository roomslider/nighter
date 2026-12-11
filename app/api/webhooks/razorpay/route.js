import { createHmac, timingSafeEqual } from "node:crypto";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { jsonError } from "../../../../lib/http.js";
import { isWhatsAppConfigured, notifyRestaurant } from "../../../../lib/whatsapp.js";
import { notifyCustomerOrderStatusSafely } from "../../../../lib/customer-push.js";
import { notifyPendingKitchenOrders } from "../../../../lib/kitchen-notifications.js";

export const runtime = "nodejs";

export async function POST(request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const signature = request.headers.get("x-razorpay-signature") || "";
  if (!secret) return jsonError("Payment webhook is not configured.", 503);
  if (!/^[a-f\d]{64}$/i.test(signature)) return jsonError("Webhook signature is invalid.", 400);

  const rawBody = await request.text();
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return jsonError("Webhook signature could not be verified.", 400);
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return jsonError("Webhook body is invalid.", 400);
  }
  if (!["payment.captured", "order.paid"].includes(event.event)) {
    return Response.json({ received: true, ignored: true });
  }

  const payment = event.payload?.payment?.entity;
  const orderId = payment?.order_id;
  const paymentId = payment?.id;
  if (
    typeof orderId !== "string" ||
    typeof paymentId !== "string" ||
    payment?.status !== "captured" ||
    payment?.currency !== "INR"
  ) {
    return jsonError("Captured payment details are invalid.", 400);
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Order storage is not configured.", 503);
  }

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("*")
    .eq("razorpay_order_id", orderId)
    .maybeSingle();
  if (orderError) {
    console.error("Could not load the webhook order:", orderError.message);
    return jsonError("Could not process the payment event.", 500);
  }
  if (!order) return jsonError("Order not found.", 404);
  if (order.payment_status === "paid" && order.razorpay_payment_id === paymentId) {
    return Response.json({ received: true, duplicate: true });
  }
  if (
    order.payment_status !== "pending" ||
    payment.amount !== order.total_inr * 100
  ) {
    return jsonError("Payment does not match an order awaiting capture.", 409);
  }

  const { data: updatedOrder, error: updateError } = await supabase
    .from("orders")
    .update({
      payment_status: "paid",
      status: "placed",
      workflow_status: "placed",
      razorpay_payment_id: paymentId,
      updated_at: new Date().toISOString()
    })
    .eq("id", order.id)
    .eq("payment_status", "pending")
    .select("id,order_number,status")
    .maybeSingle();
  if (updateError) {
    console.error("Could not confirm webhook payment:", updateError.message);
    return jsonError("Could not confirm the paid order.", 500);
  }
  if (!updatedOrder) {
    const { data: currentOrder, error: currentError } = await supabase
      .from("orders")
      .select("payment_status,razorpay_payment_id")
      .eq("id", order.id)
      .maybeSingle();
    if (currentError) {
      console.error("Could not confirm concurrent webhook state:", currentError.message);
      return jsonError("Could not confirm the paid order.", 500);
    }
    if (currentOrder?.payment_status === "paid" && currentOrder.razorpay_payment_id === paymentId) {
      return Response.json({ received: true, duplicate: true });
    }
    return jsonError("Payment event did not update the order.", 409);
  }

  const { error: eventError } = await supabase.from("order_status_events").insert({
    order_id: order.id,
    status: "placed",
    note: "Payment captured; order placed."
  });
  if (eventError) console.error("Could not record webhook order history:", eventError.message);
  await notifyCustomerOrderStatusSafely(
    supabase,
    order.customer_id,
    order.order_number,
    "placed"
  );
  try {
    await notifyPendingKitchenOrders(supabase);
  } catch (error) {
    console.error("Could not notify kitchen about the paid order:", error.message);
  }

  let notificationStatus = "failed";
  if (isWhatsAppConfigured()) {
    try {
      await notifyRestaurant(order);
      notificationStatus = "sent";
    } catch (error) {
      console.error("Restaurant WhatsApp notification failed:", error.message);
    }
  }
  const { error: notificationError } = await supabase
    .from("orders")
    .update({ notification_status: notificationStatus })
    .eq("id", order.id);
  if (notificationError) console.error("Could not save webhook notification status:", notificationError.message);

  return Response.json({ received: true, order: updatedOrder });
}

import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { jsonError, readJson } from "../../../../lib/http.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { isWhatsAppConfigured, notifyRestaurant } from "../../../../lib/whatsapp.js";
import { notifyCustomerOrderStatusSafely } from "../../../../lib/customer-push.js";
import { notifyPendingKitchenOrders } from "../../../../lib/kitchen-notifications.js";

export const runtime = "nodejs";

export async function POST(request) {
  const input = await readJson(request);
  const orderId = typeof input?.razorpay_order_id === "string" ? input.razorpay_order_id : "";
  const paymentId = typeof input?.razorpay_payment_id === "string" ? input.razorpay_payment_id : "";
  const signature = typeof input?.razorpay_signature === "string" ? input.razorpay_signature : "";
  if (!orderId || !paymentId || !/^[a-f\d]{64}$/i.test(signature)) {
    return jsonError("Payment verification details are invalid.", 400);
  }
  if (!process.env.RAZORPAY_KEY_SECRET || !process.env.RAZORPAY_KEY_ID) {
    return jsonError("Online payments are not configured yet.", 503);
  }

  const expected = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const received = Buffer.from(signature, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return jsonError("Payment signature could not be verified.", 400);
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
    console.error("Could not load the payment order:", orderError.message);
    return jsonError("Could not verify this order.", 500);
  }
  if (!order) return jsonError("Order not found.", 404);
  if (order.payment_status === "paid" && order.razorpay_payment_id === paymentId) {
    return Response.json({ order: {
      id: order.id,
      order_number: order.order_number,
      status: order.status,
      total_inr: order.total_inr
    } });
  }
  if (order.payment_status !== "pending") return jsonError("This order is not awaiting payment.", 409);

  const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
  });
  let payment;
  try {
    payment = await razorpay.payments.fetch(paymentId);
  } catch (error) {
    console.error("Could not verify the Razorpay payment:", error.message);
    return jsonError("Could not verify the payment with Razorpay.", 502);
  }
  if (
    payment.order_id !== orderId ||
    payment.amount !== order.total_inr * 100 ||
    payment.currency !== "INR" ||
    payment.status !== "captured"
  ) {
    return jsonError("Payment is not captured for the expected amount.", 409);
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
    .select("id,order_number,status,payment_status,total_inr")
    .maybeSingle();
  if (updateError) {
    console.error("Could not confirm the paid order:", updateError.message);
    return jsonError("Payment succeeded, but order confirmation needs support.", 500);
  }
  if (!updatedOrder) {
    const { data: currentOrder, error: currentError } = await supabase
      .from("orders")
      .select("id,order_number,status,payment_status,razorpay_payment_id,total_inr")
      .eq("id", order.id)
      .maybeSingle();
    if (currentError) {
      console.error("Could not confirm concurrent payment state:", currentError.message);
      return jsonError("Payment succeeded, but order confirmation needs support.", 500);
    }
    if (currentOrder?.payment_status === "paid" && currentOrder.razorpay_payment_id === paymentId) {
      return Response.json({ order: currentOrder });
    }
    return jsonError("Order state changed; contact support before retrying.", 409);
  }

  const { error: eventError } = await supabase.from("order_status_events").insert({
    order_id: order.id,
    status: "placed",
    note: "Payment captured; order placed."
  });
  if (eventError) console.error("Could not record paid-order history:", eventError.message);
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

  let notificationWarning = null;
  if (isWhatsAppConfigured()) {
    try {
      await notifyRestaurant(order);
      const { error: notificationError } = await supabase
        .from("orders")
        .update({ notification_status: "sent" })
        .eq("id", order.id);
      if (notificationError) console.error("Could not save WhatsApp status:", notificationError.message);
    } catch (error) {
      notificationWarning = "Payment succeeded, but restaurant WhatsApp notification failed.";
      console.error("Restaurant WhatsApp notification failed:", error.message);
      const { error: notificationError } = await supabase
        .from("orders")
        .update({ notification_status: "failed" })
        .eq("id", order.id);
      if (notificationError) console.error("Could not save failed WhatsApp status:", notificationError.message);
    }
  } else {
    notificationWarning = "Payment succeeded, but WhatsApp restaurant notifications are not configured.";
    const { error: notificationError } = await supabase
      .from("orders")
      .update({ notification_status: "failed" })
      .eq("id", order.id);
    if (notificationError) console.error("Could not save missing WhatsApp status:", notificationError.message);
  }

  return Response.json({ order: updatedOrder, notificationWarning });
}

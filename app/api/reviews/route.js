import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import { requireCustomer, requireRole } from "../../../lib/auth.js";
import { jsonError, readJson } from "../../../lib/http.js";
import { workflowStatus } from "../../../lib/order-workflow.js";

export const runtime = "nodejs";

async function getReviewAccess(request) {
  const customer = await requireCustomer(request);
  if (!customer.response) {
    return { user: customer.user, role: customer.user.app_metadata?.role || "customer" };
  }
  const staff = await requireRole(request, ["admin", "kitchen"]);
  if (staff.response) return staff;
  return { user: staff.user, role: staff.user.app_metadata.role };
}

export async function GET(request) {
  const access = await getReviewAccess(request);
  if (access.response) return access.response;
  const orderId = new URL(request.url).searchParams.get("orderId");

  try {
    const supabase = getSupabaseAdmin();
    if (access.role === "customer") {
      if (!orderId) return jsonError("Order ID is required.", 400);
      const { data: order, error: orderError } = await supabase
        .from("orders")
        .select("id,customer_id,workflow_status,status")
        .eq("id", orderId)
        .maybeSingle();
      if (orderError) throw orderError;
      if (!order || order.customer_id !== access.user.id) return jsonError("Order not found.", 404);
      const { data: review, error } = await supabase
        .from("order_reviews")
        .select("id,rating,review,staff_reply,created_at")
        .eq("order_id", orderId)
        .maybeSingle();
      if (error) throw error;
      return Response.json({
        review,
        eligible: workflowStatus(order) === "delivered"
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const { data: reviews, error } = await supabase
      .from("order_reviews")
      .select("id,order_id,rating,review,staff_reply,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    const orderIds = [...new Set((reviews || []).map((review) => review.order_id))];
    let orderNumbers = new Map();
    if (orderIds.length) {
      const { data: orders, error: orderError } = await supabase
        .from("orders")
        .select("id,order_number")
        .in("id", orderIds);
      if (orderError) throw orderError;
      orderNumbers = new Map((orders || []).map((order) => [order.id, order.order_number]));
    }
    return Response.json({
      reviews: (reviews || []).map((review) => ({
        ...review,
        order_number: orderNumbers.get(review.order_id) || "Order"
      }))
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load reviews:", error.message);
    return jsonError("Could not load reviews.", 500);
  }
}

export async function POST(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  const orderId = typeof input?.orderId === "string" ? input.orderId : "";
  const rating = Number(input?.rating);
  const review = typeof input?.review === "string" ? input.review.trim() : "";
  if (!orderId || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return jsonError("Choose a rating from 1 to 5.", 400);
  }
  if (review.length > 1500) return jsonError("Reviews must be 1,500 characters or fewer.", 400);

  try {
    const supabase = getSupabaseAdmin();
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id,customer_id,workflow_status,status")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order || order.customer_id !== access.user.id) return jsonError("Order not found.", 404);
    if (workflowStatus(order) !== "delivered") {
      return jsonError("You can review an order after it is delivered.", 409);
    }

    const { data: saved, error } = await supabase
      .from("order_reviews")
      .insert({
        order_id: orderId,
        customer_id: access.user.id,
        rating,
        review
      })
      .select("id,rating,review,staff_reply,created_at")
      .single();
    if (error?.code === "23505") return jsonError("You have already reviewed this order.", 409);
    if (error) throw error;
    return Response.json({ review: saved }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not save order review:", error.message);
    return jsonError("Could not save this review.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireRole(request, ["admin", "kitchen"]);
  if (access.response) return access.response;
  const input = await readJson(request);
  const reviewId = typeof input?.reviewId === "string" ? input.reviewId : "";
  const reply = typeof input?.reply === "string" ? input.reply.trim() : "";
  if (!reviewId || reply.length < 2 || reply.length > 1000) {
    return jsonError("Enter a reply between 2 and 1,000 characters.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: saved, error } = await supabase
      .from("order_reviews")
      .update({
        staff_reply: reply,
        staff_reply_by: access.user.id,
        updated_at: new Date().toISOString()
      })
      .eq("id", reviewId)
      .select("id,staff_reply,updated_at")
      .maybeSingle();
    if (error) throw error;
    if (!saved) return jsonError("Review not found.", 404);
    return Response.json({ review: saved }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not reply to review:", error.message);
    return jsonError("Could not save the reply.", 500);
  }
}

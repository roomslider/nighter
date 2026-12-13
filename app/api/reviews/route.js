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
        .select("id,rating,review,rider_rating,rider_review,staff_reply,created_at")
        .eq("order_id", orderId)
        .maybeSingle();
      if (error) throw error;
      const { data: itemRatings, error: itemRatingsError } = await supabase
        .from("order_item_reviews")
        .select("menu_item_id,rating")
        .eq("order_id", orderId);
      if (itemRatingsError) throw itemRatingsError;
      return Response.json({
        review,
        itemRatings: itemRatings || [],
        eligible: workflowStatus(order) === "delivered"
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const { data: reviews, error } = await supabase
      .from("order_reviews")
      .select("id,order_id,rating,review,rider_rating,rider_review,staff_reply,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    return Response.json({
      reviews: (reviews || []).map(({ id, rating, review, rider_rating, rider_review }) => ({
        id,
        rating,
        review,
        rider_rating,
        rider_review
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
  const hasRiderRating = input?.riderRating !== undefined && input?.riderRating !== null;
  const riderRating = hasRiderRating ? Number(input.riderRating) : null;
  const hasRiderReview = input?.riderReview !== undefined;
  const riderReview = typeof input?.riderReview === "string" ? input.riderReview.trim() : "";
  if (!orderId || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return jsonError("Choose a rating from 1 to 5.", 400);
  }
  if (review.length > 300) return jsonError("Reviews must be 300 characters or fewer.", 400);
  if ((hasRiderRating && (!Number.isInteger(riderRating) || riderRating < 1 || riderRating > 5)) ||
      (hasRiderReview && typeof input.riderReview !== "string") ||
      riderReview.length > 300) {
    return jsonError("Choose a valid rider rating and review.", 400);
  }
  if (!Array.isArray(input?.itemRatings)) return jsonError("Rate each item in your order.", 400);

  try {
    const supabase = getSupabaseAdmin();
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id,customer_id,workflow_status,status,items")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order || order.customer_id !== access.user.id) return jsonError("Order not found.", 404);
    if (workflowStatus(order) !== "delivered") {
      return jsonError("You can review an order after it is delivered.", 409);
    }

    const itemIds = [...new Set((Array.isArray(order.items) ? order.items : [])
      .map((item) => item?.menu_item_id)
      .filter((id) => typeof id === "string"))];
    const suppliedRatings = new Map();
    for (const itemRating of input.itemRatings) {
      if (typeof itemRating?.menuItemId !== "string" ||
          !Number.isInteger(Number(itemRating.rating)) ||
          Number(itemRating.rating) < 1 || Number(itemRating.rating) > 5 ||
          !itemIds.includes(itemRating.menuItemId)) {
        return jsonError("An item rating is invalid.", 400);
      }
      suppliedRatings.set(itemRating.menuItemId, Number(itemRating.rating));
    }
    if (suppliedRatings.size !== itemIds.length) {
      return jsonError("Rate every item in your order.", 400);
    }

    const { data: existingReview, error: existingError } = await supabase
      .from("order_reviews")
      .select("id,rider_rating,rider_review")
      .eq("order_id", orderId)
      .maybeSingle();
    if (existingError) throw existingError;
    const savedRiderRating = hasRiderRating ? riderRating : existingReview?.rider_rating ?? null;
    const savedRiderReview = hasRiderReview ? riderReview : existingReview?.rider_review || "";
    const savedResult = existingReview
      ? await supabase.from("order_reviews")
          .update({
            rating,
            review,
            rider_rating: savedRiderRating,
            rider_review: savedRiderReview,
            updated_at: new Date().toISOString()
          })
          .eq("id", existingReview.id)
          .select("id,rating,review,rider_rating,rider_review,staff_reply,created_at")
          .single()
      : await supabase.from("order_reviews")
          .insert({
            order_id: orderId,
            customer_id: access.user.id,
            rating,
            review,
            rider_rating: savedRiderRating,
            rider_review: savedRiderReview
          })
          .select("id,rating,review,rider_rating,rider_review,staff_reply,created_at")
          .single();
    if (savedResult.error) throw savedResult.error;
    const { error: itemRatingsError } = await supabase.from("order_item_reviews")
      .upsert(itemIds.map((menuItemId) => ({
        order_id: orderId,
        customer_id: access.user.id,
        menu_item_id: menuItemId,
        rating: suppliedRatings.get(menuItemId)
      })), { onConflict: "order_id,menu_item_id" });
    if (itemRatingsError) throw itemRatingsError;
    const saved = savedResult.data;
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

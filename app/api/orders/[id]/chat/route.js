import { getSupabaseAdmin } from "../../../../../lib/supabase-admin.js";
import { requireCustomer, requireRole } from "../../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../../lib/http.js";
import { workflowStatus } from "../../../../../lib/order-workflow.js";

export const runtime = "nodejs";

const PRE_PICKUP_STATUSES = ["placed", "accepted", "preparing", "ready"];
const POST_PICKUP_STATUSES = ["picked_up", "out_for_delivery"];
const CLOSED_STATUSES = ["delivered", "rejected", "cancelled"];

async function getAccess(request) {
  const customer = await requireCustomer(request);
  if (!customer.response) {
    return { user: customer.user, role: customer.user.app_metadata?.role || "customer" };
  }
  const staff = await requireRole(request, ["admin", "kitchen", "rider"]);
  if (staff.response) return staff;
  return { user: staff.user, role: staff.user.app_metadata.role };
}

function permissions(order, user, role) {
  const status = workflowStatus(order);
  const isCustomer = role === "customer" && order.customer_id === user.id;
  const isAdmin = role === "admin";
  const isKitchen = role === "kitchen" && PRE_PICKUP_STATUSES.includes(status);
  const isRider = role === "rider" && order.assigned_rider_id === user.id &&
    [...POST_PICKUP_STATUSES, "delivered"].includes(status);
  const isClosed = CLOSED_STATUSES.includes(status);
  const canRead = isCustomer || isAdmin || isKitchen || isRider;
  const canSend = !isClosed && (
    (isCustomer && status !== "pending_payment") ||
    (role === "kitchen" && PRE_PICKUP_STATUSES.includes(status)) ||
    (role === "rider" && order.assigned_rider_id === user.id && POST_PICKUP_STATUSES.includes(status))
  );
  return { canRead, canSend };
}

async function loadOrder(supabase, orderId) {
  const { data: order, error } = await supabase
    .from("orders")
    .select("id,customer_id,assigned_rider_id,status,workflow_status")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw error;
  return order;
}

export async function GET(request, { params }) {
  const access = await getAccess(request);
  if (access.response) return access.response;
  const { id } = await params;

  try {
    const supabase = getSupabaseAdmin();
    const order = await loadOrder(supabase, id);
    if (!order) return jsonError("Order not found.", 404);
    const accessForOrder = permissions(order, access.user, access.role);
    if (!accessForOrder.canRead) return jsonError("You cannot access this order chat.", 403);

    const { data: messages, error } = await supabase
      .from("order_chat_messages")
      .select("id,sender_role,body,created_at")
      .eq("order_id", id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    return Response.json({
      messages: messages.reverse(),
      canSend: accessForOrder.canSend,
      status: workflowStatus(order)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load order chat:", error.message);
    return jsonError("Could not load this order chat.", 500);
  }
}

export async function POST(request, { params }) {
  const access = await getAccess(request);
  if (access.response) return access.response;
  const { id } = await params;
  const input = await readJson(request);
  const body = typeof input?.body === "string" ? input.body.trim() : "";
  if (!body || body.length > 2000) {
    return jsonError("Enter a chat message of up to 2,000 characters.", 400);
  }
  if (!["customer", "kitchen", "rider"].includes(access.role)) {
    return jsonError("Admins can view order chats but cannot send messages.", 403);
  }

  try {
    const supabase = getSupabaseAdmin();
    const order = await loadOrder(supabase, id);
    if (!order) return jsonError("Order not found.", 404);
    const accessForOrder = permissions(order, access.user, access.role);
    if (!accessForOrder.canSend) {
      return jsonError("Order chat is closed or not available to your role at this stage.", 403);
    }

    const { data: message, error } = await supabase
      .from("order_chat_messages")
      .insert({
        order_id: id,
        sender_id: access.user.id,
        sender_role: access.role,
        body
      })
      .select("id,sender_role,body,created_at")
      .single();
    if (error) throw error;
    return Response.json({ message }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not send order chat message:", error.message);
    return jsonError("Could not send this message.", 500);
  }
}

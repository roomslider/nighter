import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError } from "../../../../lib/http.js";

export const runtime = "nodejs";

const CURRENT_ORDER_STATUSES = [
  "pending_payment",
  "placed",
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
    const [total, current, delivered] = await Promise.all([
      supabase.from("orders").select("id", { count: "exact", head: true }),
      supabase.from("orders")
        .select("id", { count: "exact", head: true })
        .in("workflow_status", CURRENT_ORDER_STATUSES),
      supabase.from("orders")
        .select("id", { count: "exact", head: true })
        .eq("workflow_status", "delivered")
    ]);
    const error = total.error || current.error || delivered.error;
    if (error) throw error;

    return Response.json({
      summary: {
        totalOrders: total.count || 0,
        currentOrders: current.count || 0,
        deliveredOrders: delivered.count || 0
      }
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load admin dashboard summary:", error.message);
    return jsonError("Could not load dashboard order counts.", 500);
  }
}

import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  try {
    const supabase = getSupabaseAdmin();
    const [{ data: orders, error: orderError }, { data: riders, error: riderError }] = await Promise.all([
      supabase.from("orders")
        .select("id,order_number,customer_name,workflow_status,delivery_latitude,delivery_longitude,assigned_rider_id")
        .in("workflow_status", ["accepted", "preparing", "ready", "picked_up", "out_for_delivery"])
        .not("delivery_latitude", "is", null)
        .not("delivery_longitude", "is", null)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("rider_presence")
        .select("rider_id,latitude,longitude,updated_at,online")
        .eq("online", true)
        .gt("updated_at", new Date(Date.now() - 120_000).toISOString())
    ]);
    if (orderError || riderError) throw orderError || riderError;
    return Response.json({
      customers: (orders || []).map((order) => ({
        id: order.id,
        label: `${order.order_number} · ${order.customer_name}`,
        latitude: order.delivery_latitude,
        longitude: order.delivery_longitude,
        status: order.workflow_status
      })),
      riders: (riders || []).filter((rider) =>
        Number.isFinite(rider.latitude) && Number.isFinite(rider.longitude)
      ).map((rider) => ({
        id: rider.rider_id,
        label: "Active rider",
        latitude: rider.latitude,
        longitude: rider.longitude,
        updatedAt: rider.updated_at
      }))
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load admin live map:", error.message);
    return jsonError("Could not load the live map.", 503);
  }
}

import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireRole } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function POST(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;
  const input = await readJson(request);
  const { orderId, latitude, longitude } = input || {};
  if (typeof orderId !== "string" ||
      typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return jsonError("A valid order ID and GPS coordinates are required.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id")
      .eq("id", orderId)
      .eq("assigned_rider_id", access.user.id)
      .eq("workflow_status", "out_for_delivery")
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order) return jsonError("Location sharing is only enabled for your active assigned deliveries.", 403);

    const { error } = await supabase.from("rider_locations").upsert({
      order_id: orderId,
      rider_id: access.user.id,
      latitude,
      longitude,
      updated_at: new Date().toISOString()
    }, { onConflict: "order_id" });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    console.error("Could not save rider location:", error.message);
    return jsonError("Could not share the rider location.", 500);
  }
}

export async function DELETE(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from("rider_locations")
      .delete()
      .eq("rider_id", access.user.id);
    if (error) throw error;
    return Response.json({ deleted: true });
  } catch (error) {
    console.error("Could not clear rider locations:", error.message);
    return jsonError("Could not clear shared rider locations.", 500);
  }
}

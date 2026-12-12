import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { jsonError } from "../../../../lib/http.js";
import { verifyNativeRiderSession } from "../../../../lib/native-rider-session.js";

export const runtime = "nodejs";

export async function POST(request) {
  const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1];
  const session = verifyNativeRiderSession(token);
  if (!session) return jsonError("Native rider session is invalid or expired.", 401);

  let input;
  try {
    input = await request.json();
  } catch {
    return jsonError("A location update is required.", 400);
  }
  if (typeof input?.latitude !== "number" || !Number.isFinite(input.latitude) ||
      input.latitude < -90 || input.latitude > 90 ||
      typeof input?.longitude !== "number" || !Number.isFinite(input.longitude) ||
      input.longitude < -180 || input.longitude > 180) {
    return jsonError("A valid GPS location is required.", 400);
  }
  const orderIds = input.orderIds ?? [];
  if (!Array.isArray(orderIds) || orderIds.length > 2 ||
      orderIds.some((id) => typeof id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) {
    return jsonError("Active delivery IDs are invalid.", 400);
  }
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("rider_presence").upsert({
      rider_id: session.userId,
      online: true,
      latitude: input.latitude,
      longitude: input.longitude,
      updated_at: new Date().toISOString()
    }, { onConflict: "rider_id" });
    if (error) throw error;
    if (orderIds.length) {
      const { data: activeOrders, error: orderError } = await supabase
        .from("orders")
        .select("id")
        .in("id", orderIds)
        .eq("assigned_rider_id", session.userId)
        .eq("workflow_status", "out_for_delivery");
      if (orderError) throw orderError;
      if (activeOrders?.length) {
        const { error: locationError } = await supabase.from("rider_locations").upsert(
          activeOrders.map(({ id }) => ({
            order_id: id,
            rider_id: session.userId,
            latitude: input.latitude,
            longitude: input.longitude,
            updated_at: new Date().toISOString()
          })),
          { onConflict: "order_id" }
        );
        if (locationError) throw locationError;
      }
    }
    return Response.json({ online: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not save native rider location:", error.message);
    return jsonError("Could not update rider location.", 500);
  }
}

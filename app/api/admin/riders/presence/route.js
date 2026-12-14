import { getSupabaseAdmin } from "../../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../../lib/http.js";

export const runtime = "nodejs";

const RIDER_ID_PATTERN = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const ACTIVE_RIDER_WORKFLOWS = ["accepted", "preparing", "ready", "picked_up", "out_for_delivery"];

function isFreshLocation(location) {
  return Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude) &&
    Date.now() - new Date(location.updated_at || 0).getTime() < 120_000;
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  if (typeof input?.riderId !== "string" || !RIDER_ID_PATTERN.test(input.riderId) ||
      typeof input.online !== "boolean") {
    return jsonError("Choose a rider account and online or offline status.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: riderResult, error: riderError } = await supabase.auth.admin.getUserById(input.riderId);
    if (riderError) throw riderError;
    if (riderResult.user?.app_metadata?.role !== "rider") {
      return jsonError("Choose an account with the rider role.", 400);
    }

    if (!input.online) {
      const { error } = await supabase.from("rider_presence").upsert({
        rider_id: input.riderId,
        online: false,
        latitude: null,
        longitude: null,
        updated_at: new Date().toISOString()
      }, { onConflict: "rider_id" });
      if (error) throw error;
      return Response.json({ riderId: input.riderId, online: false });
    }

    const { data: presence, error: presenceError } = await supabase
      .from("rider_presence")
      .select("latitude,longitude,updated_at")
      .eq("rider_id", input.riderId)
      .maybeSingle();
    if (presenceError) throw presenceError;

    let location = isFreshLocation(presence) ? presence : null;
    if (!location) {
      const { data: assignedOrders, error: ordersError } = await supabase
        .from("orders")
        .select("id")
        .eq("assigned_rider_id", input.riderId)
        .in("workflow_status", ACTIVE_RIDER_WORKFLOWS);
      if (ordersError) throw ordersError;
      if (assignedOrders?.length) {
        const { data: deliveryLocations, error: locationsError } = await supabase
          .from("rider_locations")
          .select("latitude,longitude,updated_at")
          .in("order_id", assignedOrders.map((order) => order.id))
          .order("updated_at", { ascending: false })
          .limit(1);
        if (locationsError) throw locationsError;
        if (isFreshLocation(deliveryLocations?.[0])) location = deliveryLocations[0];
      }
    }
    if (!location) {
      return jsonError("The rider must share a fresh GPS location before being set online.", 409);
    }

    const { error: updateError } = await supabase.from("rider_presence").upsert({
      rider_id: input.riderId,
      online: true,
      latitude: location.latitude,
      longitude: location.longitude,
      updated_at: location.updated_at
    }, { onConflict: "rider_id" });
    if (updateError) throw updateError;
    return Response.json({ riderId: input.riderId, online: true });
  } catch (error) {
    console.error("Could not update rider availability:", error.message);
    return jsonError("Could not update rider availability.", 500);
  }
}

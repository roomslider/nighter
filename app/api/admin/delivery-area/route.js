import { requireAdmin } from "../../../../lib/auth.js";
import { deliveryConfigFromSettings } from "../../../../lib/delivery-config.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";

export const runtime = "nodejs";

const SETTING_KEYS = ["kitchen_latitude", "kitchen_longitude", "delivery_radius_km"];

function settingsMap(rows) {
  return Object.fromEntries((rows || []).map(({ key, value }) => [key, value]));
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("app_settings")
      .select("key,value")
      .in("key", SETTING_KEYS);
    if (error) throw error;
    const config = deliveryConfigFromSettings(settingsMap(data));
    return Response.json({
      deliveryArea: { hub: config.hub, radiusKm: config.radiusKm }
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load delivery-area settings:", error.message);
    return jsonError("Could not load delivery-area settings.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonError("Delivery-area settings are required.", 400);
  }
  const updates = [];
  if (input.hub !== undefined) {
    const { latitude, longitude } = input.hub || {};
    if (typeof latitude !== "number" || !Number.isFinite(latitude) ||
        latitude < -90 || latitude > 90 ||
        typeof longitude !== "number" || !Number.isFinite(longitude) ||
        longitude < -180 || longitude > 180) {
      return jsonError("Hub latitude or longitude is invalid.", 400);
    }
    updates.push(["kitchen_latitude", latitude], ["kitchen_longitude", longitude]);
  }
  if (input.radiusKm !== undefined) {
    if (typeof input.radiusKm !== "number" || !Number.isFinite(input.radiusKm) ||
        input.radiusKm < 1 || input.radiusKm > 50) {
      return jsonError("Delivery radius must be between 1 and 50 km.", 400);
    }
    updates.push(["delivery_radius_km", input.radiusKm]);
  }
  if (!updates.length) return jsonError("No supported delivery-area settings were supplied.", 400);

  try {
    const supabase = getSupabaseAdmin();
    const { data, error: loadError } = await supabase
      .from("app_settings")
      .select("key,value")
      .in("key", SETTING_KEYS);
    if (loadError) throw loadError;
    const next = {
      ...settingsMap(data),
      ...Object.fromEntries(updates)
    };
    const { error } = await supabase
      .from("app_settings")
      .upsert(updates.map(([key, value]) => ({
        key,
        value,
        updated_by: access.user.id,
        updated_at: new Date().toISOString()
      })), { onConflict: "key" });
    if (error) throw error;
    const config = deliveryConfigFromSettings(next);
    return Response.json({
      deliveryArea: { hub: config.hub, radiusKm: config.radiusKm }
    });
  } catch (error) {
    console.error("Could not save delivery-area settings:", error.message);
    return jsonError("Could not save delivery-area settings.", 500);
  }
}

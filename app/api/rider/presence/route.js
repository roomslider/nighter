import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireRole } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data: presence, error } = await supabase
      .from("rider_presence")
      .select("online,latitude,longitude,updated_at")
      .eq("rider_id", access.user.id)
      .maybeSingle();
    if (error) throw error;

    const fresh = presence?.online === true &&
      Date.now() - new Date(presence.updated_at).getTime() < 120000;
    return Response.json({
      online: fresh,
      updatedAt: presence?.updated_at || null,
      location: fresh && Number.isFinite(presence.latitude) && Number.isFinite(presence.longitude)
        ? { latitude: presence.latitude, longitude: presence.longitude }
        : null
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load rider shift status:", error.message);
    return jsonError("Could not load rider shift status.", 500);
  }
}

export async function POST(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;

  const input = await readJson(request);
  if (typeof input?.online !== "boolean") {
    return jsonError("Choose whether the rider is online or offline.", 400);
  }
  if (input.online && (
    typeof input.latitude !== "number" || !Number.isFinite(input.latitude) ||
    input.latitude < -90 || input.latitude > 90 ||
    typeof input.longitude !== "number" || !Number.isFinite(input.longitude) ||
    input.longitude < -180 || input.longitude > 180
  )) {
    return jsonError("A fresh GPS location is required to start a shift.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const row = {
      rider_id: access.user.id,
      online: input.online,
      latitude: input.online ? input.latitude : null,
      longitude: input.online ? input.longitude : null,
      updated_at: new Date().toISOString()
    };
    const { error } = await supabase.from("rider_presence").upsert(row, { onConflict: "rider_id" });
    if (error) throw error;
    return Response.json({ online: input.online }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not update rider shift status:", error.message);
    return jsonError("Could not update the rider shift.", 500);
  }
}

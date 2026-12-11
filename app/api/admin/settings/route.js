import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { MINIMUM_ORDER_TOTAL_INR } from "../../../../lib/order-pricing.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", "minimum_order_total")
      .maybeSingle();
    if (error) throw error;
    const value = Number(data?.value);
    return Response.json({
      minimumOrderTotalInr: Number.isInteger(value) && value >= 0
        ? value
        : MINIMUM_ORDER_TOTAL_INR
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load app settings:", error.message);
    return jsonError("Settings storage is not configured.", 503);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  const minimum = Number(input?.minimumOrderTotalInr);
  if (!Number.isInteger(minimum) || minimum < 0) {
    return jsonError("Minimum order must be a non-negative whole number.", 400);
  }
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from("app_settings")
      .upsert({
        key: "minimum_order_total",
        value: minimum,
        updated_by: access.user.id,
        updated_at: new Date().toISOString()
      }, { onConflict: "key" });
    if (error) throw error;
    return Response.json({ minimumOrderTotalInr: minimum });
  } catch (error) {
    console.error("Could not save app settings:", error.message);
    return jsonError("Could not save settings.", 500);
  }
}

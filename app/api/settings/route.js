import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import { jsonError } from "../../../lib/http.js";
import { MINIMUM_ORDER_TOTAL_INR } from "../../../lib/order-pricing.js";

export const runtime = "nodejs";

export async function GET() {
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
    console.warn("Could not load order settings:", error.message);
    return Response.json(
      { minimumOrderTotalInr: MINIMUM_ORDER_TOTAL_INR },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}

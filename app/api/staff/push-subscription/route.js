import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireRole } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

const STAFF_ROLES = ["admin", "kitchen", "rider"];

export async function POST(request) {
  const access = await requireRole(request, STAFF_ROLES);
  if (access.response) return access.response;

  const input = await readJson(request);
  const subscription = input?.subscription;
  if (!subscription || typeof subscription.endpoint !== "string" || subscription.endpoint.length > 2048 ||
      typeof subscription.keys?.p256dh !== "string" || subscription.keys.p256dh.length > 256 ||
      typeof subscription.keys?.auth !== "string" || subscription.keys.auth.length > 256) {
    return jsonError("A valid Web Push subscription is required.", 400);
  }
  try {
    const endpoint = new URL(subscription.endpoint);
    if (endpoint.protocol !== "https:") return jsonError("A secure notification endpoint is required.", 400);
    const supabase = getSupabaseAdmin();
    const { data: existing, error: existingError } = await supabase
      .from("staff_push_subscriptions")
      .select("user_id")
      .eq("endpoint", endpoint.toString())
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing && existing.user_id !== access.user.id) {
      return jsonError("This notification endpoint is already registered to another account.", 409);
    }
    const { error } = await supabase.from("staff_push_subscriptions").upsert({
      user_id: access.user.id,
      endpoint: endpoint.toString(),
      subscription,
      updated_at: new Date().toISOString()
    }, { onConflict: "endpoint" });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    console.error("Could not save staff push subscription:", error.message);
    return jsonError("Could not enable push notifications.", 500);
  }
}

import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireRole } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function POST(request) {
  const access = await requireRole(request, ["kitchen", "rider"]);
  if (access.response) return access.response;

  const input = await readJson(request);
  if (typeof input?.token !== "string" || input.token.length < 20 || input.token.length > 4096) {
    return jsonError("A valid Firebase registration token is required.", 400);
  }
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("staff_fcm_tokens").upsert({
      user_id: access.user.id,
      role: access.user.app_metadata.role,
      token: input.token,
      updated_at: new Date().toISOString()
    }, { onConflict: "token" });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    console.error("Could not save staff FCM token:", error.message);
    return jsonError("Could not enable native notifications.", 500);
  }
}

export async function DELETE(request) {
  const access = await requireRole(request, ["kitchen", "rider"]);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.token !== "string") return jsonError("A registration token is required.", 400);
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("staff_fcm_tokens")
      .delete()
      .eq("user_id", access.user.id)
      .eq("token", input.token);
    if (error) throw error;
    return Response.json({ removed: true });
  } catch (error) {
    console.error("Could not remove staff FCM token:", error.message);
    return jsonError("Could not disable native notifications.", 500);
  }
}

import { getRequestUser } from "../../../../lib/auth.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

const APP_ROLES = new Set(["customer", "admin", "kitchen", "rider"]);

async function getAppAccess(request) {
  try {
    const user = await getRequestUser(request);
    if (!user) return { response: jsonError("Sign in to continue.", 401) };
    const role = user.app_metadata?.role || "customer";
    if (!APP_ROLES.has(role)) return { response: jsonError("This account cannot register app notifications.", 403) };
    return { user, role };
  } catch (error) {
    return { response: jsonError(error.message || "Sign in to continue.", 401) };
  }
}

function isValidToken(token) {
  return typeof token === "string" && token.length >= 20 && token.length <= 4096;
}

export async function POST(request) {
  const access = await getAppAccess(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (!isValidToken(input?.token)) {
    return jsonError("A valid Firebase registration token is required.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("app_fcm_tokens").upsert({
      user_id: access.user.id,
      role: access.role,
      token: input.token,
      updated_at: new Date().toISOString()
    }, { onConflict: "token" });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    console.error("Could not save app FCM token:", error.message);
    return jsonError("Could not enable native notifications.", 500);
  }
}

export async function DELETE(request) {
  const access = await getAppAccess(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (!isValidToken(input?.token)) return jsonError("A valid registration token is required.", 400);
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("app_fcm_tokens")
      .delete()
      .eq("user_id", access.user.id)
      .eq("token", input.token);
    if (error) throw error;
    return Response.json({ removed: true });
  } catch (error) {
    console.error("Could not remove app FCM token:", error.message);
    return jsonError("Could not disable native notifications.", 500);
  }
}

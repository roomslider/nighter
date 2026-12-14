import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { sendAppFcm } from "../../../../lib/firebase-admin.js";

export const runtime = "nodejs";

const AUDIENCE_ROLES = {
  customers: ["customer"],
  staff: ["kitchen", "rider"],
  everyone: ["customer", "kitchen", "rider", "admin"]
};

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("admin_notification_schedules")
      .select("id,label,title,body,send_time,active,last_sent_on")
      .order("send_time");
    if (error) throw error;
    return Response.json({ schedules: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load admin notification schedules:", error.message);
    return jsonError("Could not load notification schedules. Apply the notification schedule migration first.", 503);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  if (typeof input?.id !== "string" || !input.id.trim()) {
    return jsonError("Schedule ID is required.", 400);
  }
  if (typeof input.sendTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.sendTime)) {
    return jsonError("Choose a valid send time.", 400);
  }
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (title.length < 2 || title.length > 80) {
    return jsonError("Notification title must be between 2 and 80 characters.", 400);
  }
  if (body.length < 2 || body.length > 240) {
    return jsonError("Notification message must be between 2 and 240 characters.", 400);
  }
  if (typeof input.active !== "boolean") {
    return jsonError("Schedule enabled must be true or false.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("admin_notification_schedules")
      .update({
        send_time: `${input.sendTime}:00`,
        title,
        body,
        active: input.active,
        updated_at: new Date().toISOString()
      })
      .eq("id", input.id)
      .select("id,label,title,body,send_time,active,last_sent_on")
      .maybeSingle();
    if (error) throw error;
    if (!data) return jsonError("Notification schedule not found.", 404);
    return Response.json({ schedule: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not update admin notification schedule:", error.message);
    return jsonError("Could not save this notification schedule.", 500);
  }
}

export async function POST(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  const body = typeof input?.body === "string" ? input.body.trim() : "";
  const audience = input?.audience;
  if (title.length < 2 || title.length > 80) {
    return jsonError("Notification title must be between 2 and 80 characters.", 400);
  }
  if (body.length < 2 || body.length > 240) {
    return jsonError("Notification message must be between 2 and 240 characters.", 400);
  }
  if (!Object.hasOwn(AUDIENCE_ROLES, audience)) {
    return jsonError("Choose customers, staff, or everyone as the audience.", 400);
  }
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return jsonError("Native push notifications are not configured on the server.", 503);
  }

  try {
    const supabase = getSupabaseAdmin();
    const roles = AUDIENCE_ROLES[audience];
    const [appTokens, staffTokens] = await Promise.all([
      supabase.from("app_fcm_tokens").select("user_id,role").in("role", roles),
      supabase.from("staff_fcm_tokens").select("user_id,role").in("role", roles)
    ]);
    if (appTokens.error) throw appTokens.error;
    if (staffTokens.error) throw staffTokens.error;
    const userIds = [...new Set([
      ...(appTokens.data || []).map(({ user_id }) => user_id),
      ...(staffTokens.data || []).map(({ user_id }) => user_id)
    ])];
    if (!userIds.length) {
      return Response.json({ sent: 0, recipients: 0, message: "No app devices are registered for this audience yet." });
    }

    const result = await sendAppFcm(supabase, userIds, {
      title,
      body,
      url: "/",
      tag: `admin-broadcast-${Date.now()}`,
      type: "admin_broadcast"
    });
    if (!result.configured) {
      return jsonError("Native push notifications are not configured on the server.", 503);
    }
    return Response.json({
      sent: result.sent,
      recipients: userIds.length,
      message: result.sent
        ? `Notification sent to ${result.sent} device${result.sent === 1 ? "" : "s"}.`
        : "No active app devices received this notification."
    });
  } catch (error) {
    console.error("Could not send admin app notification:", error.message);
    return jsonError("Could not send the app notification.", 500);
  }
}

import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireRole } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { sendRiderOfferPushes } from "../../../../lib/staff-push.js";

export const runtime = "nodejs";

const SESSION_ID_PATTERN = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export async function POST(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;

  const input = await readJson(request);
  if (typeof input?.sessionId !== "string" || !SESSION_ID_PATTERN.test(input.sessionId)) {
    return jsonError("A valid rider session ID is required.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: existingSession, error: existingSessionError } = await supabase
      .from("rider_app_sessions")
      .select("rider_id")
      .eq("session_id", input.sessionId)
      .maybeSingle();
    if (existingSessionError) throw existingSessionError;
    if (existingSession && existingSession.rider_id !== access.user.id) {
      return jsonError("This rider session belongs to another account.", 409);
    }
    const { error: sessionError } = await supabase.from("rider_app_sessions").upsert({
      session_id: input.sessionId,
      rider_id: access.user.id,
      last_seen_at: new Date().toISOString()
    }, { onConflict: "session_id" });
    if (sessionError) throw sessionError;

    const { data: offers, error: dispatchError } = await supabase.rpc("process_rider_dispatch_queue");
    if (dispatchError) throw dispatchError;

    await sendRiderOfferPushes(supabase, offers || []);

    return Response.json({ active: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not refresh rider app session:", error.message);
    return jsonError("Could not refresh rider availability.", 500);
  }
}

export async function DELETE(request) {
  const access = await requireRole(request, ["rider"]);
  if (access.response) return access.response;

  const input = await readJson(request);
  if (typeof input?.sessionId !== "string" || !SESSION_ID_PATTERN.test(input.sessionId)) {
    return jsonError("A valid rider session ID is required.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("rider_app_sessions")
      .delete()
      .eq("session_id", input.sessionId)
      .eq("rider_id", access.user.id);
    if (error) throw error;
    return Response.json({ active: false });
  } catch (error) {
    console.error("Could not close rider app session:", error.message);
    return jsonError("Could not update rider availability.", 500);
  }
}

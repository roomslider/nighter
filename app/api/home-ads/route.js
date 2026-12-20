import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import { jsonError } from "../../../lib/http.js";

export const runtime = "nodejs";

export async function GET() {
  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Home ads are not configured.", 503);
  }

  const { data, error } = await supabase
    .from("home_ads")
    .select("id,title,description,image_url,action_type,action_label,action_value,position")
    .eq("active", true)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) {
    console.error("Could not load home ads:", error.message);
    return jsonError("Could not load home ads.", 500);
  }
  return Response.json({ ads: data }, { headers: { "Cache-Control": "no-store" } });
}

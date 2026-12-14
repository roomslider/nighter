import { requireCustomer } from "../../../../lib/auth.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { jsonError } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function POST(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.rpc("record_customer_activity", {
      p_user_id: access.user.id
    });
    if (error) throw error;
    return Response.json({ recorded: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not record customer activity:", error.message);
    return jsonError("Could not update customer activity.", 500);
  }
}

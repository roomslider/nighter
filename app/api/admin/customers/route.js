import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError } from "../../../../lib/http.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const [{ data: profiles, error: profileError }, { data: authData, error: authError }] = await Promise.all([
      supabase
        .from("customer_profiles")
        .select("id,username,full_name,phone,age,updated_at")
        .order("updated_at", { ascending: false }),
      supabase.auth.admin.listUsers({ page: 1, perPage: 1000 })
    ]);
    if (profileError) throw profileError;
    if (authError) throw authError;

    const authById = new Map(authData.users.map((user) => [user.id, user]));
    const profileIds = new Set((profiles || []).map((profile) => profile.id));
    const customers = (profiles || []).map((profile) => {
      const account = authById.get(profile.id);
      return {
        id: profile.id,
        username: profile.username,
        name: profile.full_name,
        phone: profile.phone,
        age: profile.age,
        email: account?.email || "",
        provider: account?.app_metadata?.provider || "",
        lastSignIn: account?.last_sign_in_at || null,
        updatedAt: profile.updated_at
      };
    });

    for (const account of authData.users) {
      if (profileIds.has(account.id) || account.app_metadata?.role) continue;
      customers.push({
        id: account.id,
        username: "",
        name: account.user_metadata?.full_name || account.user_metadata?.name || "",
        phone: account.phone || account.user_metadata?.phone || "",
        age: null,
        email: account.email || "",
        provider: account.app_metadata?.provider || "",
        lastSignIn: account.last_sign_in_at || null,
        updatedAt: account.updated_at || null
      });
    }
    return Response.json({ customers });
  } catch (error) {
    console.error("Could not load customer profiles:", error.message);
    return jsonError("Could not load customer profiles.", 500);
  }
}

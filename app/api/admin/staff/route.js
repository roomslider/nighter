import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

const STAFF_ROLES = new Set(["admin", "kitchen", "rider"]);

async function findUserByEmail(supabase, email) {
  const perPage = 100;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const found = data.users.find((user) => user.email?.toLowerCase() === email);
    if (found) return found;
    if (data.users.length < perPage) return null;
  }
  throw new Error("Too many users to search. Contact support.");
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) throw error;
    const riderIds = data.users
      .filter((user) => user.app_metadata?.role === "rider")
      .map((user) => user.id);
    let presenceById = new Map();
    if (riderIds.length) {
      const { data: presence, error: presenceError } = await supabase
        .from("rider_presence")
        .select("rider_id,online,updated_at")
        .in("rider_id", riderIds);
      if (presenceError) throw presenceError;
      presenceById = new Map((presence || []).map((row) => [row.rider_id, row]));
    }
    const staff = data.users
      .filter((user) => STAFF_ROLES.has(user.app_metadata?.role))
      .map((user) => ({
        id: user.id,
        email: user.email,
        role: user.app_metadata.role,
        ...(user.app_metadata.role === "rider" ? {
          online: Boolean(presenceById.get(user.id)?.online) &&
            Date.now() - new Date(presenceById.get(user.id)?.updated_at || 0).getTime() < 120000
        } : {})
      }));
    return Response.json({ staff });
  } catch (error) {
    console.error("Could not load staff accounts:", error.message);
    return jsonError("Could not load staff accounts.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  const role = input?.role;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !STAFF_ROLES.has(role)) {
    return jsonError("Enter a valid email and choose admin, kitchen, or rider.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const user = await findUserByEmail(supabase, email);
    if (!user) return jsonError("No account found for that email. The user must sign in once first.", 404);

    const { data, error } = await supabase.auth.admin.updateUserById(user.id, {
      app_metadata: { ...user.app_metadata, role }
    });
    if (error) throw error;
    return Response.json({
      staff: {
        id: data.user.id,
        email: data.user.email,
        role: data.user.app_metadata.role
      }
    });
  } catch (error) {
    console.error("Could not update a staff role:", error.message);
    return jsonError("Could not update this account’s role.", 500);
  }
}

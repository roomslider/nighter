import { createClient } from "@supabase/supabase-js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function POST(request) {
  const input = await readJson(request);
  const refreshToken = typeof input?.refresh_token === "string"
    ? input.refresh_token.trim()
    : "";
  if (!refreshToken || refreshToken.length > 4096) {
    return jsonError("A valid refresh token is required.", 400);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    console.error("Staff session refresh is missing Supabase client configuration.");
    return jsonError("Staff sign-in is not configured.", 500);
  }

  const auth = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  try {
    const { data, error } = await auth.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session) {
      return jsonError("Your sign-in expired. Please sign in again.", 401);
    }
    const role = data.user?.app_metadata?.role;
    if (role !== "kitchen" && role !== "rider" && role !== "admin") {
      return jsonError("This app is for kitchen, rider, and admin accounts.", 403);
    }
    return Response.json({
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token
      },
      role
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not refresh staff session:", error.message);
    return jsonError("Your sign-in expired. Please sign in again.", 401);
  }
}

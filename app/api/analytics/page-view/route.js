import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

const PRIVATE_PATHS = ["/admin", "/kitchen", "/rider", "/api"];

export async function POST(request) {
  const input = await readJson(request);
  const pagePath = input?.path;
  if (
    typeof pagePath !== "string" ||
    !/^\/[A-Za-z0-9/_-]{0,179}$/.test(pagePath) ||
    pagePath.includes("//")
  ) {
    return jsonError("Page path is invalid.", 400);
  }
  if (PRIVATE_PATHS.some((path) => pagePath === path || pagePath.startsWith(`${path}/`))) {
    return new Response(null, { status: 204 });
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Analytics storage is not configured.", 503);
  }

  const { error } = await supabase.rpc("record_site_page_view", { p_page_path: pagePath });
  if (error) {
    console.error("Could not record page view:", error.message);
    return jsonError("Could not record this page view.", 500);
  }
  return new Response(null, { status: 204 });
}

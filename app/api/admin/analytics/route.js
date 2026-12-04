import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Analytics storage is not configured.", 503);
  }

  const { data, error } = await supabase.rpc("get_site_page_analytics", { p_days: 14 });
  if (error) {
    console.error("Could not load page analytics:", error.message);
    return jsonError("Could not load page analytics. Apply the latest Supabase schema.", 500);
  }

  const countsByDate = new Map();
  const countsByPage = new Map();
  for (const row of data || []) {
    countsByDate.set(row.day, (countsByDate.get(row.day) || 0) + Number(row.visits));
    countsByPage.set(row.page_path, (countsByPage.get(row.page_path) || 0) + Number(row.visits));
  }

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const [year, month, day] = today.split("-").map(Number);
  const todayUtc = Date.UTC(year, month - 1, day);
  const daily = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(todayUtc - (13 - index) * 86400000).toISOString().slice(0, 10);
    return { date, visits: countsByDate.get(date) || 0 };
  });
  const pages = Array.from(countsByPage, ([path, visits]) => ({ path, visits }))
    .sort((left, right) => right.visits - left.visits || left.path.localeCompare(right.path));

  return Response.json({
    daily,
    pages,
    total: daily.reduce((sum, item) => sum + item.visits, 0)
  }, { headers: { "Cache-Control": "no-store" } });
}

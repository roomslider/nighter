import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError } from "../../../../lib/http.js";
import { aggregateItemSales } from "../../../../lib/admin-item-sales.js";

export const runtime = "nodejs";

function indiaDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata"
  }).format(new Date());
}

function dayBounds(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [year, month, day] = date.split("-").map(Number);
  if (
    new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) !== date
  ) {
    return null;
  }
  const start = Date.UTC(year, month - 1, day) - 330 * 60_000;
  return {
    start: new Date(start).toISOString(),
    end: new Date(start + 86_400_000).toISOString()
  };
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const date = new URL(request.url).searchParams.get("date") || indiaDate();
  const bounds = dayBounds(date);
  if (!bounds) {
    return jsonError("Sales date must be a valid YYYY-MM-DD date.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: orders, error } = await supabase
      .from("orders")
      .select("id,items")
      .eq("workflow_status", "delivered")
      .gte("delivered_at", bounds.start)
      .lt("delivered_at", bounds.end);
    if (error) throw error;

    return Response.json(
      {
        date,
        items: aggregateItemSales(orders)
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Could not load item-level sales:", error.message);
    return jsonError("Could not load item-level sales.", 500);
  }
}

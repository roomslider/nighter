import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Menu storage is not configured.", 503);
  }

  const { data, error } = await supabase
    .from("menu_items")
    .select("*")
    .order("position")
    .limit(500);
  if (error) {
    console.error("Could not load admin menu:", error.message);
    return jsonError("Could not load the menu.", 500);
  }
  return Response.json({ items: data }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.id !== "string") return jsonError("Menu item ID is required.", 400);

  const update = {};
  if (input.active !== undefined) {
    if (typeof input.active !== "boolean") return jsonError("Active must be true or false.", 400);
    update.active = input.active;
  }
  if (input.description !== undefined) {
    if (typeof input.description !== "string" || input.description.length > 500) {
      return jsonError("Description must be 500 characters or fewer.", 400);
    }
    update.description = input.description.trim();
  }
  if (input.quoteOnly !== undefined) {
    if (typeof input.quoteOnly !== "boolean") return jsonError("Quote-only must be true or false.", 400);
    update.quote_only = input.quoteOnly;
  }
  if (input.priceInr !== undefined) {
    if (!Number.isInteger(input.priceInr) || input.priceInr < 0) {
      return jsonError("Price must be a non-negative whole number.", 400);
    }
    update.price_inr = input.priceInr;
    update.quote_only = false;
  } else if (update.quote_only === false) {
    return jsonError("Set a price when converting a quote-only item to a priced item.", 400);
  } else if (update.quote_only === true) {
    update.price_inr = null;
  }
  if (Object.keys(update).length === 0) return jsonError("No menu fields were supplied.", 400);
  update.updated_at = new Date().toISOString();

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Menu storage is not configured.", 503);
  }

  const { data, error } = await supabase
    .from("menu_items")
    .update(update)
    .eq("id", input.id)
    .select("*")
    .single();
  if (error) {
    console.error("Could not update menu item:", error.message);
    return jsonError("Could not update this menu item.", 500);
  }
  return Response.json({ item: data });
}

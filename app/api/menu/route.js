import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import { jsonError } from "../../../lib/http.js";

export const runtime = "nodejs";

export async function GET() {
  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Menu database is not configured.", 503);
  }

  const { data, error } = await supabase
    .from("menu_items")
    .select("id,name,category,subcategory,description,image_url,price_inr,quote_only,has_addons,position")
    .eq("active", true)
    .order("position");

  if (error) {
    console.error("Could not load the menu from Supabase:", error.message);
    return jsonError("Could not load the menu.", 500);
  }
  if (!data.length) return jsonError("The menu has not been seeded yet.", 503);

  const categories = new Map();
  for (const item of data) {
    if (!categories.has(item.category)) {
      categories.set(item.category, {
        name: item.category,
        addons: item.has_addons,
        quoteOnly: item.quote_only,
        items: []
      });
    }
    categories.get(item.category).items.push({
      id: item.id,
      name: item.name,
      price: item.price_inr,
      imageUrl: item.image_url,
      description: item.description,
      subcategory: item.subcategory,
      quoteOnly: item.quote_only
    });
  }

  return Response.json({ categories: [...categories.values()] }, {
    headers: { "Cache-Control": "no-store" }
  });
}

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
    .select("id,name,category,subcategory,description,image_url,price_inr,base_price_inr,display_price_inr,commission_exempt,quote_only,has_addons,position")
    .eq("active", true)
    .order("position");

  if (error) {
    console.error("Could not load the menu from Supabase:", error.message);
    return jsonError("Could not load the menu.", 500);
  }
  if (!data.length) return jsonError("The menu has not been seeded yet.", 503);

  const { data: itemReviews, error: ratingsError } = await supabase
    .from("order_item_reviews")
    .select("menu_item_id,rating")
    .in("menu_item_id", data.map((item) => item.id));
  if (ratingsError) {
    console.error("Could not load menu item ratings:", ratingsError.message);
    return jsonError("Menu ratings are not available.", 503);
  }
  const ratingsByItem = new Map();
  for (const review of itemReviews || []) {
    const current = ratingsByItem.get(review.menu_item_id) || { sum: 0, count: 0 };
    current.sum += Number(review.rating);
    current.count += 1;
    ratingsByItem.set(review.menu_item_id, current);
  }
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
    const basePrice = item.base_price_inr ?? item.price_inr;
    const commissionExempt = item.commission_exempt === true;
    const displayPrice = commissionExempt
      ? basePrice
      : item.display_price_inr ?? basePrice;
    const rating = ratingsByItem.get(item.id);
    categories.get(item.category).items.push({
      id: item.id,
      name: item.name,
      basePrice,
      price: displayPrice,
      markupPrice: Number.isInteger(displayPrice) && Number.isInteger(basePrice)
        ? displayPrice - basePrice
        : 0,
      commissionExempt,
      averageRating: rating?.count ? Number((rating.sum / rating.count).toFixed(1)) : null,
      ratingCount: rating?.count || 0,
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

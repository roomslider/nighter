import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { handleCreateAdminMenuItem } from "../../../../lib/admin-menu.js";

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

export async function POST(request) {
  return handleCreateAdminMenuItem(request, { requireAdmin, getSupabaseAdmin });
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
  if (input.name !== undefined) {
    if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 160) {
      return jsonError("Menu item name is required and must be 160 characters or fewer.", 400);
    }
    update.name = input.name.trim();
  }
  if (input.category !== undefined) {
    if (typeof input.category !== "string" || !input.category.trim() || input.category.trim().length > 80) {
      return jsonError("Category is required and must be 80 characters or fewer.", 400);
    }
    update.category = input.category.trim();
  }
  if (input.subcategory !== undefined) {
    if (typeof input.subcategory !== "string" || input.subcategory.trim().length > 80) {
      return jsonError("Subcategory must be 80 characters or fewer.", 400);
    }
    update.subcategory = input.subcategory.trim();
  }
  if (input.description !== undefined) {
    if (typeof input.description !== "string" || input.description.length > 500) {
      return jsonError("Description must be 500 characters or fewer.", 400);
    }
    update.description = input.description.trim();
  }
  if (input.imageUrl !== undefined) {
    if (input.imageUrl === null) {
      update.image_url = null;
    } else {
      if (typeof input.imageUrl !== "string" || input.imageUrl.length > 2048) {
        return jsonError("Image URL is invalid.", 400);
      }
      let imageUrl;
      try {
        imageUrl = new URL(input.imageUrl);
      } catch {
        return jsonError("Image URL is invalid.", 400);
      }
      const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
      if (
        !cloudName ||
        imageUrl.protocol !== "https:" ||
        imageUrl.hostname !== "res.cloudinary.com" ||
        !imageUrl.pathname.startsWith(`/${cloudName}/image/upload/`)
      ) {
        return jsonError("Choose an image uploaded to this Cloudinary account.", 400);
      }
      update.image_url = imageUrl.toString();
    }
  }
  if (input.quoteOnly !== undefined) {
    if (typeof input.quoteOnly !== "boolean") return jsonError("Quote-only must be true or false.", 400);
    update.quote_only = input.quoteOnly;
  }
  if (input.commissionExempt !== undefined && typeof input.commissionExempt !== "boolean") {
    return jsonError("Commission exemption must be true or false.", 400);
  }
  if (update.quote_only === true) {
    update.price_inr = null;
    update.base_price_inr = null;
    update.display_price_inr = null;
  }
  if (Object.keys(update).length === 0) return jsonError("No menu fields were supplied.", 400);
  update.updated_at = new Date().toISOString();

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Menu storage is not configured.", 503);
  }

  const hasPricingInput = ["basePriceInr", "customerPriceInr", "markupInr", "commissionExempt", "priceInr"]
    .some((key) => Object.hasOwn(input, key));
  if (hasPricingInput && update.quote_only !== true) {
    const { data: current, error: currentError } = await supabase
      .from("menu_items")
      .select("id,price_inr,base_price_inr,display_price_inr,commission_exempt,quote_only")
      .eq("id", input.id)
      .maybeSingle();
    if (currentError) throw currentError;
    if (!current) return jsonError("Menu item not found.", 404);
    const currentBase = current.base_price_inr ?? current.price_inr;
    const currentDisplay = current.display_price_inr ?? currentBase;
    const rawBase = input.basePriceInr ?? input.priceInr ?? currentBase;
    const basePrice = Number(rawBase);
    if (!Number.isInteger(basePrice) || basePrice < 0) {
      return jsonError("Base price must be a non-negative whole number.", 400);
    }
    const commissionExempt = input.commissionExempt ?? current.commission_exempt === true;
    const rawCustomerPrice = input.customerPriceInr;
    const rawMarkup = input.markupInr;
    const customerPrice = rawCustomerPrice === undefined ? undefined : Number(rawCustomerPrice);
    const markup = rawMarkup === undefined ? undefined : Number(rawMarkup);
    if ((customerPrice !== undefined && (!Number.isInteger(customerPrice) || customerPrice < basePrice)) ||
        (markup !== undefined && (!Number.isInteger(markup) || markup < 0))) {
      return jsonError("Customer price and markup must be whole rupee amounts, and customer price cannot be below base price.", 400);
    }
    if (customerPrice !== undefined && markup !== undefined && customerPrice !== basePrice + markup) {
      return jsonError("Customer price must equal base price plus markup.", 400);
    }
    if (commissionExempt && ((customerPrice !== undefined && customerPrice !== basePrice) ||
        (markup !== undefined && markup !== 0))) {
      return jsonError("Commission-exempt items must have zero markup and customer price equal to base price.", 400);
    }
    const priorMarkup = Math.max(0, Number(currentDisplay || 0) - Number(currentBase || 0));
    const nextMarkup = commissionExempt
      ? 0
      : markup ?? (customerPrice !== undefined ? customerPrice - basePrice : priorMarkup);
    const displayPrice = basePrice + nextMarkup;
    update.price_inr = basePrice;
    update.base_price_inr = basePrice;
    update.display_price_inr = displayPrice;
    update.commission_exempt = commissionExempt;
    update.quote_only = false;
  } else if (update.quote_only === false) {
    return jsonError("Set the base price to convert a quote-only item to a priced item.", 400);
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

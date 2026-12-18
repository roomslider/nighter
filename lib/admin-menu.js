import { randomUUID } from "node:crypto";
import { jsonError, readJson } from "./http.js";

export async function handleCreateAdminMenuItem(request, { requireAdmin, getSupabaseAdmin }) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonError("Invalid menu item.", 400);
  }

  const name = typeof input.name === "string" ? input.name.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim() : "";
  if (!name || name.length > 160) {
    return jsonError("Menu item name is required and must be 160 characters or fewer.", 400);
  }
  if (!category || category.length > 80) {
    return jsonError("Category is required and must be 80 characters or fewer.", 400);
  }

  const basePrice = input.basePriceInr;
  if (typeof basePrice !== "number" || !Number.isInteger(basePrice) || basePrice < 0) {
    return jsonError("Base price must be a non-negative whole number.", 400);
  }
  const customerPrice = Object.hasOwn(input, "customerPriceInr")
    ? input.customerPriceInr
    : basePrice;
  if (typeof customerPrice !== "number" ||
      !Number.isInteger(customerPrice) ||
      customerPrice < basePrice) {
    return jsonError("Customer price must be a whole rupee amount at least equal to the base price.", 400);
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Menu storage is not configured.", 503);
  }

  try {
    const { data: lastItem, error: positionError } = await supabase
      .from("menu_items")
      .select("position")
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (positionError) throw positionError;

    const itemToCreate = {
      id: randomUUID(),
      name,
      category,
      subcategory: null,
      description: "",
      image_url: null,
      price_inr: basePrice,
      base_price_inr: basePrice,
      display_price_inr: customerPrice,
      commission_exempt: false,
      quote_only: false,
      has_addons: false,
      active: true,
      position: (lastItem?.position ?? -1) + 1,
      updated_at: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from("menu_items")
      .insert(itemToCreate)
      .select("*")
      .single();
    if (error?.code === "23505") {
      return jsonError("A menu item with this ID already exists.", 409);
    }
    if (error) throw error;
    if (!data) throw new Error("Menu item insert returned no row.");

    return Response.json({ item: data }, { status: 201 });
  } catch (error) {
    console.error("Could not create menu item:", error.message);
    return jsonError("Could not create this menu item.", 500);
  }
}

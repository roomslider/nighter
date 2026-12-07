import { NIGHTERS_MENU } from "../nighters-menu.js";

function slug(value) {
  return String(value || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function normalizeMenu(categories) {
  return categories.map((category) => ({
    name: category.name,
    hasAddons: Boolean(category.addons),
    items: category.items.map((item) => ({
      id: item.id || `${slug(category.name)}-${slug(item.subcategory || "main")}-${slug(item.name)}`,
      name: item.name,
      category: category.name,
      subcategory: item.subcategory || "",
      description: item.description || "",
      imageUrl: item.imageUrl || item.image_url || "",
      price: item.price ?? null,
      quoteOnly: item.quoteOnly ?? Boolean(category.quoteOnly),
      hasAddons: Boolean(category.addons)
    }))
  }));
}

export const FALLBACK_MENU = normalizeMenu(NIGHTERS_MENU);

import { NIGHTERS_MENU } from "../nighters-menu.js";

function slug(value) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export const MENU_ITEMS = NIGHTERS_MENU.flatMap((category, categoryIndex) =>
  category.items.map((item, itemIndex) => ({
    id: `${slug(category.name)}-${slug(item.subcategory || "main")}-${slug(item.name)}`,
    name: item.name,
    category: category.name,
    subcategory: item.subcategory || null,
    description: item.description || "",
    price_inr: category.quoteOnly ? null : item.price,
    quote_only: Boolean(category.quoteOnly),
    has_addons: Boolean(category.addons),
    active: true,
    position: categoryIndex * 1000 + itemIndex
  }))
);

import nextEnv from "@next/env";
import { getSupabaseAdmin } from "../lib/supabase-admin.js";
import { MENU_ITEMS } from "../lib/catalog.js";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const supabase = getSupabaseAdmin();
const { error } = await supabase.from("menu_items").upsert(MENU_ITEMS, { onConflict: "id" });

if (error) {
  console.error("Could not seed the Nighters menu:", error.message);
  process.exitCode = 1;
} else {
  console.log(`Seeded ${MENU_ITEMS.length} menu items.`);
}

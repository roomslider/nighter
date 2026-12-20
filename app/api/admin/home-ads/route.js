import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { normalizeHomeAd } from "../../../../lib/home-ads.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";

export const runtime = "nodejs";

const fields = "id,title,description,image_url,action_type,action_label,action_value,active,position,created_at,updated_at";

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("home_ads")
      .select(fields)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;
    return Response.json({ ads: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load admin home ads:", error.message);
    return jsonError("Could not load home ads.", 503);
  }
}

export async function POST(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonError("Invalid home ad.", 400);
  }
  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Home ads are not configured.", 503);
  }

  if (input?.position === undefined) {
    const { data: last, error } = await supabase
      .from("home_ads")
      .select("position")
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      console.error("Could not get the next home ad position:", error.message);
      return jsonError("Could not create this home ad.", 500);
    }
    input.position = (last?.position ?? -1) + 1;
  }
  const { data: normalized, error: validationError } = normalizeHomeAd(input, {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME
  });
  if (validationError) return jsonError(validationError, 400);

  const { data, error } = await supabase
    .from("home_ads")
    .insert({
      ...normalized,
      created_by: access.user.id,
      updated_at: new Date().toISOString()
    })
    .select(fields)
    .single();
  if (error) {
    console.error("Could not create home ad:", error.message);
    return jsonError("Could not create this home ad.", 500);
  }
  return Response.json({ ad: data }, { status: 201 });
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonError("Invalid home ad.", 400);
  }
  if (typeof input.id !== "string" || !input.id.trim()) {
    return jsonError("Home ad ID is required.", 400);
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return jsonError("Home ads are not configured.", 503);
  }

  const { data: current, error: currentError } = await supabase
    .from("home_ads")
    .select(fields)
    .eq("id", input.id)
    .maybeSingle();
  if (currentError) {
    console.error("Could not load the home ad:", currentError.message);
    return jsonError("Could not update this home ad.", 500);
  }
  if (!current) return jsonError("Home ad not found.", 404);

  const merged = {
    title: input.title ?? current.title,
    description: input.description ?? current.description,
    imageUrl: input.imageUrl === undefined ? current.image_url : input.imageUrl,
    actionType: input.actionType ?? current.action_type,
    actionLabel: input.actionLabel === undefined ? current.action_label : input.actionLabel,
    actionValue: input.actionValue === undefined ? current.action_value : input.actionValue,
    active: input.active ?? current.active,
    position: input.position ?? current.position
  };
  const { data: normalized, error: validationError } = normalizeHomeAd(merged, {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME
  });
  if (validationError) return jsonError(validationError, 400);

  const { data, error } = await supabase
    .from("home_ads")
    .update({ ...normalized, updated_at: new Date().toISOString() })
    .eq("id", input.id)
    .select(fields)
    .maybeSingle();
  if (error) {
    console.error("Could not update home ad:", error.message);
    return jsonError("Could not update this home ad.", 500);
  }
  if (!data) return jsonError("Home ad not found.", 404);
  return Response.json({ ad: data });
}

import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { normalizeCouponCode } from "../../../../lib/coupons.js";

export const runtime = "nodejs";

function parseDate(value, label) {
  if (value === null || value === undefined || value === "") return { value: null };
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    return { error: `${label} must be a valid date and time.` };
  }
  return { value: new Date(value).toISOString() };
}

function validateDiscount(type, value) {
  return ["fixed", "percent"].includes(type) &&
    Number.isInteger(value) &&
    value > 0 &&
    (type !== "percent" || value <= 100);
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("coupons")
      .select("code,discount_type,discount_value,minimum_subtotal_inr,active,starts_at,expires_at,created_at,updated_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return Response.json({ coupons: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load coupons:", error.message);
    return jsonError("Coupon storage is not configured.", 503);
  }
}

export async function POST(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonError("Invalid coupon request.", 400);
  }
  const code = normalizeCouponCode(input?.code);
  const type = input?.discountType;
  const value = Number(input?.discountValue);
  const minimum = Number(input?.minimumSubtotalInr ?? 0);
  if (!code) return jsonError("Coupon codes must use 3–32 letters, numbers, or hyphens.", 400);
  if (!validateDiscount(type, value)) return jsonError("Enter a valid fixed-amount or percentage discount.", 400);
  if (!Number.isInteger(minimum) || minimum < 0) return jsonError("Minimum subtotal must be a non-negative whole number.", 400);

  const startsAt = parseDate(input.startsAt, "Start date");
  const expiresAt = parseDate(input.expiresAt, "Expiry date");
  if (startsAt.error) return jsonError(startsAt.error, 400);
  if (expiresAt.error) return jsonError(expiresAt.error, 400);
  if (startsAt.value && expiresAt.value && expiresAt.value <= startsAt.value) {
    return jsonError("Expiry must be after the start date.", 400);
  }
  if (input.active !== undefined && typeof input.active !== "boolean") {
    return jsonError("Active must be true or false.", 400);
  }

  try {
    const { data, error } = await getSupabaseAdmin()
      .from("coupons")
      .insert({
        code,
        discount_type: type,
        discount_value: value,
        minimum_subtotal_inr: minimum,
        active: input.active ?? true,
        starts_at: startsAt.value,
        expires_at: expiresAt.value,
        created_by: access.user.id,
        updated_at: new Date().toISOString()
      })
      .select("code,discount_type,discount_value,minimum_subtotal_inr,active,starts_at,expires_at")
      .single();
    if (error?.code === "23505") return jsonError("A coupon with this code already exists.", 409);
    if (error) throw error;
    return Response.json({ coupon: data }, { status: 201 });
  } catch (error) {
    console.error("Could not create coupon:", error.message);
    return jsonError("Could not create coupon.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonError("Invalid coupon request.", 400);
  }
  const code = normalizeCouponCode(input?.code);
  if (!code) return jsonError("A valid coupon code is required.", 400);

  const update = {};
  if (input.discountType !== undefined) update.discount_type = input.discountType;
  if (input.discountValue !== undefined) update.discount_value = Number(input.discountValue);
  if (input.minimumSubtotalInr !== undefined) update.minimum_subtotal_inr = Number(input.minimumSubtotalInr);
  if (input.active !== undefined) update.active = input.active;
  if (input.startsAt !== undefined) {
    const parsed = parseDate(input.startsAt, "Start date");
    if (parsed.error) return jsonError(parsed.error, 400);
    update.starts_at = parsed.value;
  }
  if (input.expiresAt !== undefined) {
    const parsed = parseDate(input.expiresAt, "Expiry date");
    if (parsed.error) return jsonError(parsed.error, 400);
    update.expires_at = parsed.value;
  }
  if (Object.keys(update).length === 0) return jsonError("No coupon fields were supplied.", 400);
  if (update.active !== undefined && typeof update.active !== "boolean") {
    return jsonError("Active must be true or false.", 400);
  }
  if (update.minimum_subtotal_inr !== undefined &&
      (!Number.isInteger(update.minimum_subtotal_inr) || update.minimum_subtotal_inr < 0)) {
    return jsonError("Minimum subtotal must be a non-negative whole number.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: current, error: currentError } = await supabase
      .from("coupons")
      .select("discount_type,discount_value,starts_at,expires_at")
      .eq("code", code)
      .maybeSingle();
    if (currentError) throw currentError;
    if (!current) return jsonError("Coupon not found.", 404);
    const type = update.discount_type ?? current.discount_type;
    const value = update.discount_value ?? current.discount_value;
    if (!validateDiscount(type, value)) return jsonError("Enter a valid fixed-amount or percentage discount.", 400);
    const startsAt = update.starts_at === undefined ? current.starts_at : update.starts_at;
    const expiresAt = update.expires_at === undefined ? current.expires_at : update.expires_at;
    if (startsAt && expiresAt && new Date(expiresAt) <= new Date(startsAt)) {
      return jsonError("Expiry must be after the start date.", 400);
    }

    update.updated_at = new Date().toISOString();
    const { data, error } = await supabase
      .from("coupons")
      .update(update)
      .eq("code", code)
      .select("code,discount_type,discount_value,minimum_subtotal_inr,active,starts_at,expires_at")
      .maybeSingle();
    if (error) throw error;
    if (!data) return jsonError("Coupon not found.", 404);
    return Response.json({ coupon: data });
  } catch (error) {
    console.error("Could not update coupon:", error.message);
    return jsonError("Could not update coupon.", 500);
  }
}

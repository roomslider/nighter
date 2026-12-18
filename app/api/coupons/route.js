import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import { jsonError, readJson } from "../../../lib/http.js";
import { requireCustomer } from "../../../lib/auth.js";
import { couponDiscountInr, isCouponActive, normalizeCouponCode } from "../../../lib/coupons.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;

  try {
    const { data, error } = await getSupabaseAdmin()
      .from("coupons")
      .select("code,discount_type,discount_value,minimum_subtotal_inr,active,starts_at,expires_at")
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;

    return Response.json(
      { coupons: (data || []).filter((coupon) => isCouponActive(coupon)) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Could not load active coupons:", error.message);
    return jsonError("Could not load available coupons.", 503);
  }
}

export async function POST(request) {
  const input = await readJson(request);
  const code = normalizeCouponCode(input?.code);
  const subtotalInr = Number(input?.subtotalInr);
  if (!code || !Number.isInteger(subtotalInr) || subtotalInr < 0) {
    return jsonError("Enter a valid coupon code and cart subtotal.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: coupon, error } = await supabase
      .from("coupons")
      .select("code,discount_type,discount_value,minimum_subtotal_inr,active,starts_at,expires_at")
      .eq("code", code)
      .maybeSingle();
    if (error) throw error;
    if (!coupon || !isCouponActive(coupon)) return jsonError("This coupon is not active.", 404);
    if (subtotalInr < coupon.minimum_subtotal_inr) {
      return jsonError(`This coupon requires an items subtotal of at least ₹${coupon.minimum_subtotal_inr}.`, 422);
    }

    return Response.json({
      coupon: {
        code: coupon.code,
        discount_type: coupon.discount_type,
        discount_value: coupon.discount_value,
        minimum_subtotal_inr: coupon.minimum_subtotal_inr
      },
      discount_inr: couponDiscountInr(coupon, subtotalInr)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not validate coupon:", error.message);
    return jsonError("Coupon validation is unavailable.", 503);
  }
}

import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import { jsonError } from "../../../lib/http.js";
import {
  deliveryPricingFromSettings,
  MINIMUM_ORDER_TOTAL_INR
} from "../../../lib/order-pricing.js";

export const runtime = "nodejs";

function validCoordinate(value, fallback, min, max) {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("app_settings")
      .select("key,value")
      .in("key", [
        "minimum_order_total",
        "free_delivery_threshold_inr", "delivery_fee_inr", "handling_charge_inr",
        "referral_bonus_inr",
        "kitchen_commission_percent", "rider_share_percent",
        "platform_share_percent", "rider_acceptance_timeout_seconds", "restaurant_open",
        "kitchen_latitude", "kitchen_longitude"
      ]);
    if (error) throw error;
    const values = Object.fromEntries((data || []).map(({ key, value }) => [key, value]));
    const deliveryPricing = deliveryPricingFromSettings(values);
    const minimum = Number(values.minimum_order_total);
    const fallbackLatitude = validCoordinate(process.env.NEXT_PUBLIC_KITCHEN_LATITUDE, 22.6952336, -90, 90);
    const fallbackLongitude = validCoordinate(process.env.NEXT_PUBLIC_KITCHEN_LONGITUDE, 75.8658768, -180, 180);
    return Response.json({
      minimumOrderTotalInr: Number.isInteger(minimum) && minimum >= 0 ? minimum : MINIMUM_ORDER_TOTAL_INR,
      ...deliveryPricing,
      referralBonusInr: validReferralBonus(values.referral_bonus_inr),
      kitchenCommissionPercent: Number(values.kitchen_commission_percent ?? 30),
      riderSharePercent: Number(values.rider_share_percent ?? 50),
      platformSharePercent: Number(values.platform_share_percent ?? 50),
      riderAcceptanceTimeoutSeconds: Number(values.rider_acceptance_timeout_seconds ?? 120),
      restaurantOpen: values.restaurant_open !== false,
      kitchenLatitude: validCoordinate(values.kitchen_latitude, fallbackLatitude, -90, 90),
      kitchenLongitude: validCoordinate(values.kitchen_longitude, fallbackLongitude, -180, 180)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.warn("Could not load order settings:", error.message);
    return Response.json(
      {
        minimumOrderTotalInr: MINIMUM_ORDER_TOTAL_INR,
        ...deliveryPricingFromSettings(),
        referralBonusInr: 0,
        kitchenCommissionPercent: 30,
        riderSharePercent: 50,
        platformSharePercent: 50,
        riderAcceptanceTimeoutSeconds: 120,
        restaurantOpen: true,
        kitchenLatitude: validCoordinate(process.env.NEXT_PUBLIC_KITCHEN_LATITUDE, 22.6952336, -90, 90),
        kitchenLongitude: validCoordinate(process.env.NEXT_PUBLIC_KITCHEN_LONGITUDE, 75.8658768, -180, 180)
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}
function validReferralBonus(value) {
  const bonus = Number(value);
  return Number.isInteger(bonus) && bonus >= 0 && bonus <= 100000 ? bonus : 0;
}

import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import {
  deliveryPricingFromSettings,
  MINIMUM_ORDER_TOTAL_INR
} from "../../../../lib/order-pricing.js";

export const runtime = "nodejs";

function validCoordinate(value, fallback, min, max) {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function validReferralBonus(value) {
  const bonus = Number(value);
  return Number.isInteger(bonus) && bonus >= 0 && bonus <= 100000 ? bonus : 0;
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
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
        "platform_share_percent", "rider_acceptance_timeout_seconds",
        "admin_alert_interval_seconds", "restaurant_open",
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
      adminAlertIntervalSeconds: Number(values.admin_alert_interval_seconds ?? 60),
      restaurantOpen: values.restaurant_open !== false,
      kitchenLatitude: validCoordinate(values.kitchen_latitude, fallbackLatitude, -90, 90),
      kitchenLongitude: validCoordinate(values.kitchen_longitude, fallbackLongitude, -180, 180)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load app settings:", error.message);
    return jsonError("Settings storage is not configured.", 503);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (!input || typeof input !== "object") return jsonError("Settings are required.", 400);
  const updates = [];
  if (input.minimumOrderTotalInr !== undefined) {
    const minimum = Number(input.minimumOrderTotalInr);
    if (!Number.isInteger(minimum) || minimum < 0) {
      return jsonError("Minimum order must be a non-negative whole number.", 400);
    }
    updates.push(["minimum_order_total", minimum]);
  }
  for (const [field, key] of [
    ["freeDeliveryThresholdInr", "free_delivery_threshold_inr"],
    ["deliveryFeeInr", "delivery_fee_inr"],
    ["handlingChargeInr", "handling_charge_inr"]
  ]) {
    if (input[field] === undefined) continue;
    const amount = Number(input[field]);
    if (!Number.isInteger(amount) || amount < 0 || amount > 100000) {
      return jsonError(`${field} must be a whole amount from ₹0 to ₹100,000.`, 400);
    }
    updates.push([key, amount]);
  }
  if (input.referralBonusInr !== undefined) {
    const bonus = Number(input.referralBonusInr);
    if (!Number.isInteger(bonus) || bonus < 0 || bonus > 100000) {
      return jsonError("Referral bonus must be a whole amount from ₹0 to ₹100,000.", 400);
    }
    updates.push(["referral_bonus_inr", bonus]);
  }

  for (const [field, key] of [
    ["kitchenCommissionPercent", "kitchen_commission_percent"],
    ["riderSharePercent", "rider_share_percent"],
    ["platformSharePercent", "platform_share_percent"]
  ]) {
    if (input[field] === undefined) continue;
    const value = Number(input[field]);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      return jsonError(`${field} must be between 0 and 100.`, 400);
    }
    updates.push([key, value]);
  }
  const riderShare = input.riderSharePercent;
  const platformShare = input.platformSharePercent;
  if ((riderShare !== undefined || platformShare !== undefined) &&
      Number(riderShare ?? 50) + Number(platformShare ?? 50) !== 100) {
    return jsonError("Rider and platform shares must total 100 percent.", 400);
  }
  if (input.riderAcceptanceTimeoutSeconds !== undefined) {
    const timeout = Number(input.riderAcceptanceTimeoutSeconds);
    if (!Number.isInteger(timeout) || timeout < 30 || timeout > 600) {
      return jsonError("Rider acceptance timeout must be between 30 and 600 seconds.", 400);
    }
    updates.push(["rider_acceptance_timeout_seconds", timeout]);
  }
  if (input.adminAlertIntervalSeconds !== undefined) {
    const interval = Number(input.adminAlertIntervalSeconds);
    if (!Number.isInteger(interval) || interval < 60 || interval > 3600) {
      return jsonError("Admin alert interval must be between 60 and 3600 seconds.", 400);
    }
    updates.push(["admin_alert_interval_seconds", interval]);
  }
  if (input.restaurantOpen !== undefined) {
    if (typeof input.restaurantOpen !== "boolean") return jsonError("Restaurant status must be open or closed.", 400);
    updates.push(["restaurant_open", input.restaurantOpen]);
  }
  for (const [field, key, min, max] of [
    ["kitchenLatitude", "kitchen_latitude", -90, 90],
    ["kitchenLongitude", "kitchen_longitude", -180, 180]
  ]) {
    if (input[field] === undefined) continue;
    const value = Number(input[field]);
    if (input[field] === null || input[field] === "" ||
        !Number.isFinite(value) || value < min || value > max) {
      return jsonError(`${field} must be between ${min} and ${max}.`, 400);
    }
    updates.push([key, value]);
  }
  if (!updates.length) return jsonError("No supported settings were supplied.", 400);
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from("app_settings")
      .upsert(updates.map(([key, value]) => ({
        key,
        value,
        updated_by: access.user.id,
        updated_at: new Date().toISOString()
      })), { onConflict: "key" });
    if (error) throw error;
    return Response.json(Object.fromEntries(updates.map(([key, value]) => [key, value])));
  } catch (error) {
    console.error("Could not save app settings:", error.message);
    return jsonError("Could not save settings.", 500);
  }
}

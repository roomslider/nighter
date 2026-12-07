import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireCustomer } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import {
  removeCustomerPushSubscription,
  saveCustomerPushSubscription
} from "../../../../lib/customer-push.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;

  try {
    const { data, error } = await getSupabaseAdmin()
      .from("customer_push_subscriptions")
      .select("id")
      .eq("user_id", access.user.id)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return Response.json({ enabled: Boolean(data) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not check customer push subscription:", error.message);
    if (error.code === "42P01" || error.code === "PGRST205") {
      return jsonError("Customer notification storage is not configured. Apply the Phase 6 database migration.", 503);
    }
    return jsonError("Could not check order notifications.", 500);
  }
}

export async function POST(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  const subscription = input?.subscription;
  if (!subscription || typeof subscription.endpoint !== "string" ||
      subscription.endpoint.length > 2048 ||
      typeof subscription.keys?.p256dh !== "string" ||
      subscription.keys.p256dh.length > 256 ||
      typeof subscription.keys?.auth !== "string" ||
      subscription.keys.auth.length > 256) {
    return jsonError("A valid Web Push subscription is required.", 400);
  }

  try {
    const endpoint = new URL(subscription.endpoint);
    if (endpoint.protocol !== "https:") {
      return jsonError("A secure notification endpoint is required.", 400);
    }
    await saveCustomerPushSubscription(getSupabaseAdmin(), access.user.id, {
      endpoint: endpoint.toString(),
      keys: subscription.keys
    });
    return Response.json({ saved: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not save customer push subscription:", error.message);
    if (error.code === "SUBSCRIPTION_OWNED") {
      return jsonError(error.message, 409);
    }
    if (error.code === "42P01" || error.code === "PGRST205") {
      return jsonError("Customer notification storage is not configured. Apply the Phase 6 database migration.", 503);
    }
    return jsonError("Could not enable order notifications.", 500);
  }
}

export async function DELETE(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (typeof input?.endpoint !== "string" || input.endpoint.length > 2048) {
    return jsonError("A valid notification endpoint is required.", 400);
  }

  try {
    const endpoint = new URL(input.endpoint);
    if (endpoint.protocol !== "https:") {
      return jsonError("A secure notification endpoint is required.", 400);
    }
    await removeCustomerPushSubscription(getSupabaseAdmin(), access.user.id, endpoint.toString());
    return Response.json({ removed: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not remove customer push subscription:", error.message);
    if (error.code === "42P01" || error.code === "PGRST205") {
      return jsonError("Customer notification storage is not configured. Apply the Phase 6 database migration.", 503);
    }
    return jsonError("Could not disable order notifications.", 500);
  }
}

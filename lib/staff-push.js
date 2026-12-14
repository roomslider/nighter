import { configureVapid, sendWebPush } from "./web-push.js";
import { sendStaffFcm } from "./firebase-admin.js";

export async function sendStaffPush(supabase, userIds, notification) {
  const ids = [...new Set(userIds.filter((id) => typeof id === "string"))];
  if (!ids.length) return { configured: false, sent: 0 };

  const webPushPromise = (async () => {
    if (!configureVapid()) return { configured: false, sent: 0 };
    const { data: subscriptions, error } = await supabase
      .from("staff_push_subscriptions")
      .select("subscription")
      .in("user_id", ids);
    if (error) throw error;
    const results = await Promise.allSettled((subscriptions || []).map(({ subscription }) =>
      sendWebPush(subscription, notification)
    ));
    return {
      configured: true,
      sent: results.filter((result) => result.status === "fulfilled").length
    };
  })();
  const nativePushPromise = sendStaffFcm(supabase, ids, notification).catch((error) => {
    console.error("Could not send native staff push:", error.message);
    return { configured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON), sent: 0 };
  });
  const [webPushResult, nativePushResult] = await Promise.all([webPushPromise, nativePushPromise]);
  return {
    configured: webPushResult.configured || nativePushResult.configured,
    sent: webPushResult.sent + nativePushResult.sent
  };
}

export async function staffUserIds(supabase, role) {
  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  return data.users
    .filter((user) => user.app_metadata?.role === role)
    .map((user) => user.id);
}

export async function sendRiderOfferPushes(supabase, value) {
  const offers = Array.isArray(value)
    ? value
    : Array.isArray(value?.offers)
      ? value.offers
      : value?.offerId ? [value] : [];
  await Promise.all(offers.map(async (offer) => {
    try {
      await sendStaffPush(supabase, [offer.riderId], {
        title: "New delivery offer",
        body: `Order ${offer.orderNumber} · accept within 2 minutes`,
        url: "/rider",
        tag: `rider-offer-${offer.offerId}`,
        role: "rider",
        type: "rider_offer",
        offerId: offer.offerId,
        orderId: offer.orderId,
        expiresAt: offer.expiresAt
      });
    } catch (error) {
      console.error("Could not notify a rider about a delivery offer:", error.message);
    }
  }));
}

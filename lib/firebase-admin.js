import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";

let firebaseApp;

function getFirebaseMessaging() {
  const credentials = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!credentials) return null;
  if (!firebaseApp) {
    const serviceAccount = JSON.parse(credentials);
    firebaseApp = getApps().find((app) => app.name === "nighters-staff") ||
      initializeApp({
        credential: cert(serviceAccount),
        ...(serviceAccount.project_id ? { projectId: serviceAccount.project_id } : {})
      }, "nighters-staff");
  }
  return getMessaging(firebaseApp);
}

export async function sendStaffFcm(supabase, userIds, payload) {
  const ids = [...new Set(userIds.filter((id) => typeof id === "string"))];
  if (!ids.length || !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) return { configured: false, sent: 0 };

  const { data: registrations, error } = await supabase
    .from("staff_fcm_tokens")
    .select("id,token")
    .in("user_id", ids);
  if (error) throw error;
  if (!registrations?.length) return { configured: true, sent: 0 };

  const messaging = getFirebaseMessaging();
  const expiresAt = payload.expiresAt ? Date.parse(payload.expiresAt) : NaN;
  const data = Object.fromEntries(Object.entries({
    title: payload.title,
    body: payload.body,
    url: payload.url,
    tag: payload.tag,
    role: payload.role,
    type: payload.type,
    orderId: payload.orderId,
    offerId: payload.offerId,
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined
  }).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, String(value)]));
  let sent = 0;
  for (let offset = 0; offset < registrations.length; offset += 500) {
    const batch = registrations.slice(offset, offset + 500);
    const result = await messaging.sendEachForMulticast({
      tokens: batch.map(({ token }) => token),
      data,
      android: { priority: "high", ttl: 60_000 }
    });
    sent += result.successCount;
    const staleIds = result.responses.flatMap((response, index) =>
      !response.success &&
      ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]
        .includes(response.error?.code)
        ? [batch[index].id]
        : []);
    if (staleIds.length) {
      const { error: deleteError } = await supabase.from("staff_fcm_tokens").delete().in("id", staleIds);
      if (deleteError) console.error("Could not remove stale native push tokens:", deleteError.message);
    }
  }
  return { configured: true, sent };
}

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

async function sendFcmRegistrations(supabase, userIds, payload, tables) {
  const ids = [...new Set(userIds.filter((id) => typeof id === "string"))];
  if (!ids.length || !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) return { configured: false, sent: 0 };

  const results = await Promise.all(tables.map(async (table) => {
    const { data, error } = await supabase
      .from(table)
      .select("id,token,role")
      .in("user_id", ids);
    if (error) throw error;
    return (data || []).map((registration) => ({ ...registration, table }));
  }));
  const seenTokens = new Set();
  const registrations = results.flat().filter(({ token }) => {
    if (seenTokens.has(token)) return false;
    seenTokens.add(token);
    return true;
  });
  if (!registrations?.length) return { configured: true, sent: 0 };

  const messaging = getFirebaseMessaging();
  const groupedRegistrations = new Map();
  for (const registration of registrations) {
    const role = payload.role || registration.role || "";
    const group = groupedRegistrations.get(role) || [];
    group.push(registration);
    groupedRegistrations.set(role, group);
  }
  let sent = 0;
  for (const [role, roleRegistrations] of groupedRegistrations) {
    const expiresAt = payload.expiresAt ? Date.parse(payload.expiresAt) : NaN;
    const data = Object.fromEntries(Object.entries({
      title: payload.title,
      body: payload.body,
      url: payload.url,
      tag: payload.tag,
      role,
      type: payload.type,
      orderId: payload.orderId,
      offerId: payload.offerId,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined
    }).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, String(value)]));
    for (let offset = 0; offset < roleRegistrations.length; offset += 500) {
      const batch = roleRegistrations.slice(offset, offset + 500);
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
          ? [{ id: batch[index].id, table: batch[index].table }]
          : []);
      for (const table of tables) {
        const idsToDelete = staleIds.filter((row) => row.table === table).map((row) => row.id);
        if (!idsToDelete.length) continue;
        const { error: deleteError } = await supabase.from(table).delete().in("id", idsToDelete);
        if (deleteError) console.error("Could not remove stale native push tokens:", deleteError.message);
      }
    }
  }
  return { configured: true, sent };
}

export async function sendUserFcm(supabase, userIds, payload) {
  return sendFcmRegistrations(supabase, userIds, payload, ["app_fcm_tokens"]);
}

export async function sendStaffFcm(supabase, userIds, payload) {
  return sendFcmRegistrations(supabase, userIds, payload, ["app_fcm_tokens", "staff_fcm_tokens"]);
}

export async function sendAppFcm(supabase, userIds, payload) {
  return sendFcmRegistrations(supabase, userIds, payload, ["app_fcm_tokens", "staff_fcm_tokens"]);
}

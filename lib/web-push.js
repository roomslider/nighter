import { sendNotification, setVapidDetails } from "web-push";

let vapidConfigured = false;

export function configureVapid() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return false;
  if (!vapidConfigured) {
    setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return true;
}

export async function sendWebPush(subscription, payload) {
  if (!configureVapid()) return false;
  await sendNotification(subscription, JSON.stringify(payload), { TTL: 60 });
  return true;
}

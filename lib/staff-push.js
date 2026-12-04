import { configureVapid, sendWebPush } from "./web-push.js";

export async function sendStaffPush(supabase, userIds, notification) {
  const ids = [...new Set(userIds.filter((id) => typeof id === "string"))];
  if (!ids.length || !configureVapid()) return { configured: false, sent: 0 };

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
}

export async function staffUserIds(supabase, role) {
  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  return data.users
    .filter((user) => user.app_metadata?.role === role)
    .map((user) => user.id);
}

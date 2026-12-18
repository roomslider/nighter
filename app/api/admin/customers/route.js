import { hasActiveCustomerBlock, requireAdmin } from "../../../../lib/auth.js";
import { jsonError } from "../../../../lib/http.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { handleAdminCustomerBlock } from "../../../../lib/admin-customer-block.js";

export const runtime = "nodejs";

const PAGE_SIZE = 1000;

async function loadAllProfiles(supabase) {
  const profiles = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("customer_profiles")
      .select("id,username,full_name,phone,updated_at")
      .order("updated_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    profiles.push(...(data || []));
    if ((data || []).length < PAGE_SIZE) return profiles;
  }
}

async function loadAllAuthUsers(supabase) {
  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < PAGE_SIZE) return users;
  }
}

async function loadOrderCounts(supabase) {
  const counts = new Map();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("orders")
      .select("customer_id")
      .not("customer_id", "is", null)
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    for (const { customer_id: customerId } of data || []) {
      counts.set(customerId, (counts.get(customerId) || 0) + 1);
    }
    if ((data || []).length < PAGE_SIZE) return counts;
  }
}

async function loadCustomerActivity(supabase) {
  const activity = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("customer_activity")
      .select("user_id,last_seen_at")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    activity.push(...(data || []));
    if ((data || []).length < PAGE_SIZE) return activity;
  }
}

function getProviders(account) {
  const metadataProviders = Array.isArray(account.app_metadata?.providers)
    ? account.app_metadata.providers
    : [];
  return [...new Set([
    account.app_metadata?.provider,
    ...metadataProviders,
    ...(account.identities || []).map((identity) => identity.provider)
  ].filter((provider) => typeof provider === "string" && provider.length > 0))];
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const [profiles, accounts, orderCounts, activity] = await Promise.all([
      loadAllProfiles(supabase),
      loadAllAuthUsers(supabase),
      loadOrderCounts(supabase),
      loadCustomerActivity(supabase)
    ]);

    const authById = new Map(accounts.map((user) => [user.id, user]));
    const activityById = new Map(activity.map((row) => [row.user_id, row.last_seen_at]));
    const activeCutoff = Date.now() - 90_000;
    const profileIds = new Set(profiles.map((profile) => profile.id));
    const customers = profiles.map((profile) => {
      const account = authById.get(profile.id);
      const lastActiveAt = activityById.get(profile.id) || null;
      return {
        id: profile.id,
        username: profile.username,
        name: profile.full_name,
        phone: profile.phone || account?.phone || account?.user_metadata?.phone || "",
        email: account?.email || "",
        providers: account ? getProviders(account) : [],
        orderCount: orderCounts.get(profile.id) || 0,
        createdAt: account?.created_at || profile.updated_at,
        lastActiveAt,
        isActive: lastActiveAt ? Date.parse(lastActiveAt) >= activeCutoff : false,
        isBlocked: hasActiveCustomerBlock(account)
      };
    });

    for (const account of accounts) {
      if (profileIds.has(account.id) || account.app_metadata?.role) continue;
      const lastActiveAt = activityById.get(account.id) || null;
      customers.push({
        id: account.id,
        username: "",
        name: account.user_metadata?.full_name || account.user_metadata?.name || "",
        phone: account.phone || account.user_metadata?.phone || "",
        email: account.email || "",
        providers: getProviders(account),
        orderCount: orderCounts.get(account.id) || 0,
        createdAt: account.created_at || account.updated_at || null,
        lastActiveAt,
        isActive: lastActiveAt ? Date.parse(lastActiveAt) >= activeCutoff : false,
        isBlocked: hasActiveCustomerBlock(account)
      });
    }
    customers.sort((left, right) =>
      new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime()
    );
    return Response.json({ customers }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load customer profiles:", error.message);
    return jsonError("Could not load customer profiles.", 500);
  }
}

export async function PATCH(request) {
  return handleAdminCustomerBlock(request);
}

import { hasActiveCustomerBlock, requireAdmin } from "./auth.js";
import { jsonError, readJson } from "./http.js";
import { getSupabaseAdmin } from "./supabase-admin.js";

export async function handleAdminCustomerBlock(request, dependencies = {}) {
  const checkAdmin = dependencies.requireAdmin || requireAdmin;
  const getAdminClient = dependencies.getSupabaseAdmin || getSupabaseAdmin;
  const access = await checkAdmin(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  const customerId = typeof input?.customerId === "string" ? input.customerId.trim() : "";
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(customerId)) {
    return jsonError("Choose a valid customer account.", 400);
  }
  if (!["block", "unblock"].includes(input?.action)) {
    return jsonError("Customer action must be block or unblock.", 400);
  }

  try {
    const supabase = getAdminClient();
    const { data: current, error: currentError } = await supabase.auth.admin.getUserById(customerId);
    if (currentError) throw currentError;
    const user = current.user;
    if (!user) return jsonError("Customer account not found.", 404);
    const role = user.app_metadata?.role;
    if (role && role !== "customer") {
      return jsonError("This account does not have the customer role.", 409);
    }

    const blocked = input.action === "block";
    if (hasActiveCustomerBlock(user) === blocked) {
      return Response.json({ customer: { id: user.id, isBlocked: blocked } });
    }
    const { data, error } = await supabase.auth.admin.updateUserById(user.id, {
      ban_duration: blocked ? "876000h" : "none",
      app_metadata: {
        ...user.app_metadata,
        nighters_customer_blocked: blocked
      }
    });
    if (error) throw error;
    if (!data.user) return jsonError("Could not update this customer account.", 500);

    return Response.json({
      customer: {
        id: data.user.id,
        isBlocked: hasActiveCustomerBlock(data.user),
        bannedUntil: data.user.banned_until || null
      }
    });
  } catch (error) {
    console.error("Could not update customer block status:", error.message);
    return jsonError("Could not update customer access.", 500);
  }
}

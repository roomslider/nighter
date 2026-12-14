import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { validateStaffAccountInput } from "../../../../lib/staff-account.js";

export const runtime = "nodejs";

const STAFF_ROLES = new Set(["admin", "kitchen", "rider"]);
const REMOVABLE_STAFF_ROLES = new Set(["kitchen", "rider"]);
const ACTIVE_RIDER_WORKFLOWS = [
  "pending_payment",
  "placed",
  "accepted",
  "preparing",
  "ready",
  "picked_up",
  "out_for_delivery"
];

async function findUserByEmail(supabase, email) {
  const perPage = 100;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const found = data.users.find((user) => user.email?.toLowerCase() === email);
    if (found) return found;
    if (data.users.length < perPage) return null;
  }
  throw new Error("Too many users to search. Contact support.");
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) throw error;
    const riderIds = data.users
      .filter((user) => user.app_metadata?.role === "rider")
      .map((user) => user.id);
    let presenceById = new Map();
    const ridersWithActiveOrders = new Set();
    const ridersWithActiveOffers = new Set();
    if (riderIds.length) {
      const [presenceResult, orderResult, offerResult] = await Promise.all([
        supabase.from("rider_presence")
          .select("rider_id,online,updated_at")
          .in("rider_id", riderIds),
        supabase.from("orders")
          .select("assigned_rider_id")
          .in("assigned_rider_id", riderIds)
          .in("workflow_status", ["accepted", "preparing", "ready", "picked_up", "out_for_delivery"]),
        supabase.from("rider_order_offers")
          .select("rider_id")
          .in("rider_id", riderIds)
          .eq("state", "offered")
          .gt("expires_at", new Date().toISOString())
      ]);
      if (presenceResult.error || orderResult.error || offerResult.error) {
        throw presenceResult.error || orderResult.error || offerResult.error;
      }
      presenceById = new Map((presenceResult.data || []).map((row) => [row.rider_id, row]));
      for (const order of orderResult.data || []) {
        ridersWithActiveOrders.add(order.assigned_rider_id);
      }
      for (const offer of offerResult.data || []) {
        ridersWithActiveOffers.add(offer.rider_id);
      }
    }
    const staff = data.users
      .filter((user) => STAFF_ROLES.has(user.app_metadata?.role))
      .map((user) => ({
        id: user.id,
        email: user.email,
        role: user.app_metadata.role,
        ...(user.app_metadata.role === "rider" ? {
          online: Boolean(presenceById.get(user.id)?.online) &&
            Date.now() - new Date(presenceById.get(user.id)?.updated_at || 0).getTime() < 120000,
          available: Boolean(presenceById.get(user.id)?.online) &&
            Date.now() - new Date(presenceById.get(user.id)?.updated_at || 0).getTime() < 120000 &&
            !ridersWithActiveOrders.has(user.id) &&
            !ridersWithActiveOffers.has(user.id)
        } : {})
      }));
    return Response.json({ staff });
  } catch (error) {
    console.error("Could not load staff accounts:", error.message);
    return jsonError("Could not load staff accounts.", 500);
  }
}

export async function POST(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  const validation = validateStaffAccountInput(input);
  if (validation.error) return jsonError(validation.error, 400);

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.admin.createUser({
      email: validation.value.email,
      password: validation.value.password,
      email_confirm: true,
      app_metadata: { role: validation.value.role }
    });
    if (error) {
      if (error.status && error.status < 500) {
        const duplicate = error.message.toLowerCase().includes("already");
        return jsonError(
          duplicate
            ? "An account already exists for this email. Assign staff access to the existing account instead."
            : error.message,
          duplicate ? 409 : error.status
        );
      }
      throw error;
    }

    return Response.json({
      staff: {
        id: data.user.id,
        email: data.user.email,
        role: data.user.app_metadata.role
      }
    }, { status: 201 });
  } catch (error) {
    console.error("Could not create a staff account:", error.message);
    return jsonError("Could not create this staff account.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  const role = input?.role;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !STAFF_ROLES.has(role)) {
    return jsonError("Enter a valid email and choose admin, kitchen, or rider.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const user = await findUserByEmail(supabase, email);
    if (!user) return jsonError("No account found for that email. The user must sign in once first.", 404);

    const { data, error } = await supabase.auth.admin.updateUserById(user.id, {
      app_metadata: { ...user.app_metadata, role }
    });
    if (error) throw error;
    return Response.json({
      staff: {
        id: data.user.id,
        email: data.user.email,
        role: data.user.app_metadata.role
      }
    });
  } catch (error) {
    console.error("Could not update a staff role:", error.message);
    return jsonError("Could not update this account’s role.", 500);
  }
}

export async function DELETE(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  const userId = typeof input?.userId === "string" ? input.userId.trim() : "";
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(userId)) {
    return jsonError("Choose a valid rider or kitchen account.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: userResult, error: userError } = await supabase.auth.admin.getUserById(userId);
    if (userError) throw userError;
    const user = userResult.user;
    if (!user) return jsonError("This staff account was not found.", 404);
    const role = user.app_metadata?.role;
    if (!REMOVABLE_STAFF_ROLES.has(role)) {
      return jsonError("Only rider or kitchen access can be removed here.", 400);
    }

    if (role === "rider") {
      const { data: activeOrders, error: orderError } = await supabase
        .from("orders")
        .select("id")
        .eq("assigned_rider_id", userId)
        .in("workflow_status", ACTIVE_RIDER_WORKFLOWS)
        .limit(1);
      if (orderError) throw orderError;
      if (activeOrders?.length) {
        return jsonError("Reassign or complete this rider’s active delivery before removing access.", 409);
      }

      const { data: activeOffers, error: offerError } = await supabase
        .from("rider_order_offers")
        .select("id")
        .eq("rider_id", userId)
        .eq("state", "offered")
        .gt("expires_at", new Date().toISOString())
        .limit(1);
      if (offerError) throw offerError;
      if (activeOffers?.length) {
        return jsonError("Wait for or resolve this rider’s active delivery offer before removing access.", 409);
      }

      const { error: presenceError } = await supabase
        .from("rider_presence")
        .update({
          online: false,
          latitude: null,
          longitude: null,
          updated_at: new Date().toISOString()
        })
        .eq("rider_id", userId);
      if (presenceError) throw presenceError;
    }

    const { error: roleError } = await supabase.auth.admin.updateUserById(userId, {
      app_metadata: { ...user.app_metadata, role: "customer" }
    });
    if (roleError) throw roleError;

    return Response.json({ removed: true, userId, role: "customer" });
  } catch (error) {
    console.error("Could not remove staff access:", error.message);
    return jsonError("Could not remove this staff account’s access.", 500);
  }
}

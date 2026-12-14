import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { RIDER_EARNING_INR } from "../../../../lib/order-workflow.js";

export const runtime = "nodejs";

const PAGE_SIZE = 1000;

function dayBounds(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [year, month, day] = date.split("-").map(Number);
  if (new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) !== date) return null;
  const utcStart = Date.UTC(year, month - 1, day) - 330 * 60_000;
  return {
    start: new Date(utcStart).toISOString(),
    end: new Date(utcStart + 86_400_000).toISOString()
  };
}

function indiaDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

async function loadDeliveredOrders(supabase, bounds) {
  const orders = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("orders")
      .select("id,order_number,customer_name,workflow_status,delivered_at,payment_method,payment_status,total_inr,base_subtotal_inr,kitchen_earning_inr,platform_earning_inr,rider_earning_inr,rider_payout_status,rider_paid_at,assigned_rider_id,kitchen_settlement_status,kitchen_settled_at,cod_cash_status,cod_cash_received_at")
      .eq("workflow_status", "delivered")
      .gte("delivered_at", bounds.start)
      .lt("delivered_at", bounds.end)
      .order("delivered_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    orders.push(...(data || []));
    if ((data || []).length < PAGE_SIZE) return orders;
  }
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const date = new URL(request.url).searchParams.get("date") || indiaDate();
  const bounds = dayBounds(date);
  if (!bounds) return jsonError("Earnings date must be a valid YYYY-MM-DD date.", 400);

  try {
    const supabase = getSupabaseAdmin();
    const orders = await loadDeliveredOrders(supabase, bounds);
    const riderIds = [...new Set(orders.map((order) => order.assigned_rider_id).filter(Boolean))];
    const riderResults = await Promise.all(riderIds.map(async (id) => {
      const { data, error } = await supabase.auth.admin.getUserById(id);
      if (error) throw error;
      return [id, data.user?.email || "Rider account"];
    }));
    const riderEmails = new Map(riderResults);
    const rows = orders.map((order) => ({
      ...order,
      cafe_earning_inr: Number(order.kitchen_earning_inr || 0),
      rider_earning_inr: Number(order.rider_earning_inr ?? RIDER_EARNING_INR),
      platform_earning_inr: Number(order.platform_earning_inr || 0),
      assigned_rider_email: order.assigned_rider_id
        ? riderEmails.get(order.assigned_rider_id) || "Rider account"
        : null
    }));
    const summary = rows.reduce((totals, order) => ({
      cafe: totals.cafe + order.cafe_earning_inr,
      rider: totals.rider + order.rider_earning_inr,
      platform: totals.platform + order.platform_earning_inr
    }), { cafe: 0, rider: 0, platform: 0 });

    return Response.json({ date, summary, orders: rows }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("Could not load earnings:", error.message);
    return jsonError("Could not load earnings and per-order settlements.", 500);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  const date = typeof input?.date === "string" ? input.date : "";
  const bounds = dayBounds(date);
  if (!bounds) return jsonError("Earnings date must be a valid YYYY-MM-DD date.", 400);
  if (!["settle_cafe", "settle_rider"].includes(input?.action)) {
    return jsonError("Bulk settlement action is invalid.", 400);
  }

  const riderId = input.action === "settle_rider" && typeof input.riderId === "string"
    ? input.riderId
    : "";
  if (input.action === "settle_rider" &&
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(riderId)) {
    return jsonError("Choose a valid rider account.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    const orders = await loadDeliveredOrders(supabase, bounds);
    if (input.action === "settle_cafe") {
      const pending = orders.filter((order) => order.kitchen_settlement_status !== "settled");
      if (!pending.length) return jsonError("All cafe orders for this date are already settled.", 409);

      const blocked = pending.filter((order) =>
        order.payment_method === "cod"
          ? order.cod_cash_status !== "received_by_admin" || order.payment_status !== "not_required"
          : order.payment_method !== "razorpay" || order.payment_status !== "paid"
      );
      if (blocked.length) {
        return jsonError(
          `${blocked.length} cafe order${blocked.length === 1 ? " is" : "s are"} not ready to settle. Confirm COD receipts and payment status first.`,
          409
        );
      }

      const now = new Date().toISOString();
      const { data: updatedOrders, error } = await supabase
        .from("orders")
        .update({
          kitchen_settlement_status: "settled",
          kitchen_settled_at: now,
          kitchen_settled_by: access.user.id,
          updated_at: now
        })
        .in("id", pending.map((order) => order.id))
        .or("kitchen_settlement_status.is.null,kitchen_settlement_status.eq.pending")
        .select("id,kitchen_settlement_status,kitchen_settled_at");
      if (error) throw error;
      return Response.json({
        updatedOrders: updatedOrders || [],
        skippedCount: pending.length - (updatedOrders || []).length
      });
    }

    const pending = orders.filter((order) =>
      order.assigned_rider_id === riderId && order.rider_payout_status !== "paid"
    );
    if (!pending.length) return jsonError("This rider has no unpaid orders for the selected date.", 409);

    const now = new Date().toISOString();
    const { data: updatedOrders, error } = await supabase
      .from("orders")
      .update({
        rider_payout_status: "paid",
        rider_paid_at: now,
        rider_paid_by: access.user.id,
        updated_at: now
      })
      .in("id", pending.map((order) => order.id))
      .or("rider_payout_status.is.null,rider_payout_status.eq.pending")
      .select("id,rider_earning_inr,rider_payout_status,rider_paid_at");
    if (error) throw error;
    return Response.json({
      updatedOrders: updatedOrders || [],
      skippedCount: pending.length - (updatedOrders || []).length
    });
  } catch (error) {
    console.error("Could not record bulk earnings settlement:", error.message);
    return jsonError("Could not record this bulk settlement.", 500);
  }
}

import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { requireAdmin } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

function indiaDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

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

function total(orders, field, fallback = 0) {
  return orders.reduce((sum, order) => sum + Number(order[field] ?? fallback), 0);
}

export async function GET(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const date = new URL(request.url).searchParams.get("date") || indiaDate();
  const bounds = dayBounds(date);
  if (!bounds) return jsonError("Settlement date must be a valid YYYY-MM-DD date.", 400);

  try {
    const supabase = getSupabaseAdmin();
    const { data: orders, error: orderError } = await supabase
      .from("orders")
      .select("id,order_number,total_inr,delivery_fee_inr,handling_fee_inr,payment_method,base_subtotal_inr,commission_inr,kitchen_earning_inr,platform_earning_inr,rider_earning_inr,workflow_status,delivered_at")
      .eq("workflow_status", "delivered")
      .gte("delivered_at", bounds.start)
      .lt("delivered_at", bounds.end);
    if (orderError) throw orderError;

    const delivered = orders || [];
    const codCollected = delivered
      .filter((order) => order.payment_method === "cod")
      .reduce((sum, order) => sum + Number(order.total_inr || 0), 0);
    const riderEarnings = total(delivered, "rider_earning_inr", 29);
    const summary = {
      date,
      orders: delivered.length,
      foodSalesInr: total(delivered, "total_inr"),
      commissionInr: total(delivered, "commission_inr"),
      deliveryFeeInr: total(delivered, "delivery_fee_inr"),
      handlingChargeInr: total(delivered, "handling_fee_inr"),
      kitchenSalesInr: total(delivered, "base_subtotal_inr"),
      kitchenEarningsInr: total(delivered, "kitchen_earning_inr"),
      riderEarningsInr: riderEarnings,
      platformEarningsInr: total(delivered, "platform_earning_inr"),
      codCollectedInr: codCollected,
      riderDepositDueInr: codCollected - riderEarnings
    };

    const { data: existing, error: existingError } = await supabase
      .from("daily_settlements")
      .select("recipient,status")
      .eq("settlement_date", date);
    if (existingError) throw existingError;
    const byRecipient = new Map((existing || []).map((row) => [row.recipient, row]));
    const amounts = {
      kitchen: summary.kitchenEarningsInr,
      rider: summary.riderEarningsInr,
      platform: summary.platformEarningsInr
    };
    for (const [recipient, amount] of Object.entries(amounts)) {
      const current = byRecipient.get(recipient);
      if (current?.status === "settled") continue;
      const { error } = current
        ? await supabase.from("daily_settlements").update({
            amount_inr: amount,
            updated_at: new Date().toISOString()
          }).eq("settlement_date", date).eq("recipient", recipient).eq("status", "pending")
        : await supabase.from("daily_settlements").insert({
            settlement_date: date,
            recipient,
            amount_inr: amount,
            status: "pending"
          });
      if (error) throw error;
    }

    const { data: deposit, error: depositError } = await supabase
      .from("daily_cod_deposits")
      .select("*")
      .eq("settlement_date", date)
      .maybeSingle();
    if (depositError) throw depositError;
    if (!deposit || deposit.status !== "deposited") {
      const record = {
        cod_collected_inr: codCollected,
        rider_earnings_inr: riderEarnings,
        deposit_due_inr: codCollected - riderEarnings,
        updated_at: new Date().toISOString()
      };
      const { error } = deposit
        ? await supabase.from("daily_cod_deposits").update(record)
            .eq("settlement_date", date).eq("status", "pending")
        : await supabase.from("daily_cod_deposits").insert({
            settlement_date: date,
            ...record,
            status: "pending"
          });
      if (error) throw error;
    }

    const [{ data: settlements, error: settlementError }, { data: depositRow, error: currentDepositError }] =
      await Promise.all([
        supabase.from("daily_settlements").select("*").eq("settlement_date", date),
        supabase.from("daily_cod_deposits").select("*").eq("settlement_date", date).maybeSingle()
      ]);
    if (settlementError || currentDepositError) throw settlementError || currentDepositError;
    const pendingDepositDue = depositRow?.status === "deposited"
      ? 0
      : Number(depositRow?.deposit_due_inr || 0);
    summary.riderDepositDueInr = pendingDepositDue;
    return Response.json({
      summary,
      settlements: settlements || [],
      codDeposit: depositRow ? { ...depositRow, pending_due_inr: pendingDepositDue } : null
    }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("Could not load daily settlements:", error.message);
    return jsonError("Hisaab is unavailable. Apply the latest Supabase migration.", 503);
  }
}

export async function PATCH(request) {
  const access = await requireAdmin(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  const date = typeof input?.date === "string" ? input.date : "";
  if (!dayBounds(date)) return jsonError("Settlement date must be a valid YYYY-MM-DD date.", 400);

  try {
    const supabase = getSupabaseAdmin();
    const now = new Date().toISOString();
    if (input.action === "settle" && ["kitchen", "rider", "platform"].includes(input.recipient)) {
      const { data, error } = await supabase.from("daily_settlements")
        .update({ status: "settled", settled_at: now, settled_by: access.user.id, updated_at: now })
        .eq("settlement_date", date)
        .eq("recipient", input.recipient)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();
      if (error) throw error;
      if (!data) return jsonError("This daily settlement was already recorded.", 409);
      return Response.json({ settlement: data });
    }
    if (input.action === "deposit_cod") {
      const { data, error } = await supabase.from("daily_cod_deposits")
        .update({ status: "deposited", deposited_at: now, deposited_by: access.user.id, updated_at: now })
        .eq("settlement_date", date)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();
      if (error) throw error;
      if (!data) return jsonError("COD deposit is already recorded or unavailable.", 409);
      return Response.json({ codDeposit: data });
    }
    return jsonError("Settlement action is invalid.", 400);
  } catch (error) {
    console.error("Could not update daily settlement:", error.message);
    return jsonError("Could not record this settlement.", 500);
  }
}

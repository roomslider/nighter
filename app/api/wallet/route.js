import { requireCustomer } from "../../../lib/auth.js";
import { jsonError } from "../../../lib/http.js";
import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";

export const runtime = "nodejs";

export async function GET(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;

  try {
    const supabase = getSupabaseAdmin();
    const [balanceResult, ledgerResult, profileResult] = await Promise.all([
      supabase.rpc("customer_wallet_balance", { p_user_id: access.user.id }),
      supabase
        .from("customer_wallet_transactions")
        .select("id,amount_inr,entry_type,description,created_at")
        .eq("customer_id", access.user.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(50),
      supabase
        .from("customer_profiles")
        .select("referral_code,profile_completed_at")
        .eq("id", access.user.id)
        .maybeSingle()
    ]);

    if (balanceResult.error) throw balanceResult.error;
    if (ledgerResult.error) throw ledgerResult.error;
    if (profileResult.error) throw profileResult.error;
    const balanceInr = Number(balanceResult.data);
    if (!Number.isInteger(balanceInr) || balanceInr < 0) {
      throw new Error("Wallet balance returned an invalid amount.");
    }

    return Response.json({
      balanceInr,
      referralCode: profileResult.data?.referral_code || null,
      profileComplete: Boolean(profileResult.data?.profile_completed_at),
      transactions: (ledgerResult.data || []).map((entry) => ({
        id: entry.id,
        amountInr: entry.amount_inr,
        type: entry.entry_type,
        description: entry.description,
        createdAt: entry.created_at
      }))
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load customer wallet:", error.message);
    return jsonError("Could not load your wallet.", 500);
  }
}

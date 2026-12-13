import { requireCustomer } from "../../../../lib/auth.js";
import { jsonError, readJson } from "../../../../lib/http.js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";

export const runtime = "nodejs";

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? local : "";
}

export async function PUT(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;

  const input = await readJson(request);
  const phone = normalizePhone(input?.phone);
  if (!phone) return jsonError("Enter a valid 10-digit Indian mobile number.", 400);

  const user = access.user;
  const metadata = user.user_metadata || {};
  const fullName = typeof metadata.full_name === "string"
    ? metadata.full_name
    : typeof metadata.name === "string" ? metadata.name : "";

  try {
    const supabase = getSupabaseAdmin();
    const { data: existingProfile, error: loadError } = await supabase
      .from("customer_profiles")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();
    if (loadError) throw loadError;

    const updatedAt = new Date().toISOString();
    const save = existingProfile
      ? supabase
        .from("customer_profiles")
        .update({ phone, updated_at: updatedAt })
        .eq("id", user.id)
        .select("username,full_name,phone,age,addresses")
        .single()
      : supabase
        .from("customer_profiles")
        .insert({
          id: user.id,
          username: `nighter_${user.id.replaceAll("-", "").slice(0, 20)}`,
          full_name: fullName.trim().slice(0, 80),
          phone,
          age: null,
          addresses: [],
          updated_at: updatedAt
        })
        .select("username,full_name,phone,age,addresses")
        .single();
    const { data, error } = await save;
    if (error) {
      if (error.code === "23505") {
        return jsonError("Could not create your profile. Please retry.", 409);
      }
      throw error;
    }

    return Response.json({ profile: data });
  } catch (error) {
    console.error("Could not save phone number to customer profile:", error.message);
    return jsonError("Could not save your phone number.", 500);
  }
}

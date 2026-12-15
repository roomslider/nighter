import { createClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "../../../../lib/supabase-admin.js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91")
    ? digits.slice(2)
    : digits;
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : "";
}

async function hashOtp(otp, key) {
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await globalThis.crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(otp)
  );
  return Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

export async function POST(request) {
  const input = await readJson(request);
  const phone = normalizePhone(input?.phone);
  const otp = typeof input?.otp === "string" ? input.otp.trim() : "";
  if (!phone || !/^\d{6}$/.test(otp)) {
    return jsonError("Enter a valid mobile number and six-digit code.", 400);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const otpHashSecret = process.env.PHONE_OTP_HMAC_SECRET;
  if (!url || !anonKey || !serviceRoleKey || !otpHashSecret) {
    console.error("Phone OTP verification is missing Supabase server configuration.");
    return jsonError("Phone sign-in is not configured.", 500);
  }

  try {
    const admin = getSupabaseAdmin();
    const otpHash = await hashOtp(otp, otpHashSecret);
    const { data: verification, error: verificationError } = await admin.rpc(
      "verify_customer_login_otp",
      { p_phone: phone, p_otp_hash: otpHash }
    );
    if (verificationError) throw verificationError;

    if (verification === "invalid") {
      return jsonError("That code is incorrect. Check it and try again.", 400);
    }
    if (verification === "expired" || verification === "locked") {
      return jsonError(
        verification === "locked"
          ? "Too many incorrect attempts. Request a new code."
          : "That code has expired. Request a new code.",
        429
      );
    }
    if (verification !== "valid") {
      throw new Error("OTP verification returned an unexpected status.");
    }

    const auth = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const { data, error } = await auth.auth.verifyOtp({
      phone,
      token: otp,
      type: "sms"
    });
    if (error || !data.session) {
      return jsonError("That code has expired. Request a new code.", 400);
    }

    return Response.json({
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token
      },
      role: data.user?.app_metadata?.role || ""
    });
  } catch (error) {
    console.error("Could not verify customer phone OTP:", error.message);
    return jsonError("Could not verify the code. Please try again.", 500);
  }
}

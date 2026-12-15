import { createClient } from "@supabase/supabase-js";
import { jsonError, readJson } from "../../../../lib/http.js";

export const runtime = "nodejs";

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91")
    ? digits.slice(2)
    : digits;
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : "";
}

export async function POST(request) {
  const input = await readJson(request);
  const phone = normalizePhone(input?.phone);
  if (!phone) return jsonError("Enter a valid 10-digit Indian mobile number.", 400);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    console.error("Staff phone OTP is missing Supabase client configuration.");
    return jsonError("Staff sign-in is not configured.", 500);
  }

  const auth = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  try {
    const { error } = await auth.auth.signInWithOtp({
      phone,
      options: { shouldCreateUser: false }
    });
    if (error) {
      console.error("Could not send staff phone OTP:", error.message);
      return jsonError("Could not send the sign-in code. Check the number and try again.", 502);
    }
    return Response.json({ sent: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not send staff phone OTP:", error.message);
    return jsonError("Could not send the sign-in code. Please try again.", 502);
  }
}

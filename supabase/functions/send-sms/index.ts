// deno-lint-ignore no-import-prefix
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

type SendSmsPayload = {
  user?: { phone?: unknown };
  sms?: { otp?: unknown };
};

const JSON_HEADERS = { "Content-Type": "application/json" };
const SMS_GATE_URL = "https://api.sms-gate.app/3rdparty/v1/messages";
const OTP_LIFETIME_SECONDS = 300;

function errorResponse(
  status: number,
  message: string,
  retryable = false,
): Response {
  const headers = new Headers(JSON_HEADERS);
  if (retryable) headers.set("Retry-After", "true");
  return new Response(
    JSON.stringify({ error: { http_code: status, message } }),
    { status, headers },
  );
}

function normalizeMobile(phone: string): string | null {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) {
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }
  if (digits.startsWith("91") && digits.length === 12) return `+${digits}`;

  const nationalNumber = digits.length === 11 && digits.startsWith("0")
    ? digits.slice(1)
    : digits;
  return /^[6-9]\d{9}$/.test(nationalNumber) ? `+91${nationalNumber}` : null;
}

async function hashOtp(otp: string, key: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(otp),
  );
  return Array.from(
    new Uint8Array(signature),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

function hookSigningSecrets(value: string): string[] {
  return value.split("|").map((secret) => {
    const trimmed = secret.trim();
    if (!trimmed.startsWith("v1,whsec_")) {
      throw new Error("Invalid hook-secret format.");
    }
    return trimmed.slice("v1,whsec_".length);
  }).filter(Boolean);
}

function verifyHook(
  rawBody: string,
  headers: Record<string, string>,
  secret: string,
): SendSmsPayload {
  for (const signingSecret of hookSigningSecrets(secret)) {
    try {
      return new Webhook(signingSecret).verify(
        rawBody,
        headers,
      ) as SendSmsPayload;
    } catch {
      // Try the next secret during signing-key rotation.
    }
  }
  throw new Error("Invalid webhook signature.");
}

async function storeOtp(
  phone: string,
  otpHash: string,
  serviceRoleKey: string,
  supabaseUrl: string,
): Promise<boolean> {
  const response = await fetch(
    `${supabaseUrl}/rest/v1/rpc/issue_customer_login_otp`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
      body: JSON.stringify({
        p_phone: phone,
        p_otp_hash: otpHash,
        p_expires_at: new Date(Date.now() + OTP_LIFETIME_SECONDS * 1000)
          .toISOString(),
      }),
      signal: AbortSignal.timeout(900),
    },
  );
  if (!response.ok) return false;
  return await response.json() === true;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") {
    return errorResponse(405, "POST is required.");
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return errorResponse(400, "The request body could not be read.");
  }

  const hookSecret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  if (!hookSecret) {
    console.error("Send SMS hook is missing SEND_SMS_HOOK_SECRET.");
    return errorResponse(500, "The SMS hook is not configured.");
  }

  let event: SendSmsPayload;
  try {
    event = verifyHook(
      rawBody,
      Object.fromEntries(request.headers),
      hookSecret,
    );
  } catch {
    console.warn("Rejected Send SMS request: signature verification failed.");
    return errorResponse(
      401,
      "The Send SMS hook signature is invalid or expired.",
    );
  }

  const phone = event.user?.phone;
  const otp = event.sms?.otp;
  if (
    typeof phone !== "string" || typeof otp !== "string" ||
    !/^\d{6}$/.test(otp)
  ) {
    return errorResponse(
      400,
      "The signed request has an invalid phone number or OTP.",
    );
  }

  const mobile = normalizeMobile(phone);
  if (!mobile) {
    return errorResponse(
      400,
      "Enter a valid phone number, including its country code.",
    );
  }

  const username = Deno.env.get("SMS_GATE_USERNAME");
  const password = Deno.env.get("SMS_GATE_PASSWORD");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const otpHashSecret = Deno.env.get("PHONE_OTP_HMAC_SECRET");
  if (
    !username || !password || !serviceRoleKey || !supabaseUrl ||
    !otpHashSecret
  ) {
    console.error("Send SMS hook is missing required server configuration.");
    return errorResponse(500, "SMS delivery is not configured.");
  }

  try {
    const otpHash = await hashOtp(otp, otpHashSecret);
    const stored = await storeOtp(mobile, otpHash, serviceRoleKey, supabaseUrl);
    if (!stored) {
      console.error("Could not store the OTP challenge.");
      return errorResponse(
        503,
        "OTP service is temporarily unavailable.",
        true,
      );
    }

    const authorization = btoa(`${username}:${password}`);
    const response = await fetch(SMS_GATE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${authorization}`,
      },
      body: JSON.stringify({
        textMessage: {
          text:
            `Your Nighters verification code is N-${otp}. It expires in 5 minutes. Do not share it.`,
        },
        phoneNumbers: [mobile],
      }),
      signal: AbortSignal.timeout(3200),
    });

    if (response.ok) {
      return new Response("{}", { status: 200, headers: JSON_HEADERS });
    }

    console.error("SMSGate rejected OTP delivery.", {
      status: response.status,
    });
    const retryable = response.status === 429 || response.status >= 500;
    return errorResponse(
      retryable ? 503 : 502,
      retryable
        ? "SMSGate is temporarily unavailable. Retry sending the code."
        : "SMSGate did not accept the message. Check the gateway configuration.",
      retryable,
    );
  } catch (error) {
    console.error(
      error instanceof Error && error.name === "TimeoutError"
        ? "SMSGate OTP request timed out."
        : "Could not deliver the OTP through SMSGate.",
    );
    return errorResponse(
      503,
      "SMSGate could not be reached. Retry sending the code.",
      true,
    );
  }
});

import { createHmac, timingSafeEqual } from "node:crypto";

const SESSION_LIFETIME_SECONDS = 12 * 60 * 60;

function sessionSecret() {
  const secret = process.env.NATIVE_RIDER_SESSION_SECRET;
  return typeof secret === "string" && secret.length >= 32 ? secret : null;
}

export function issueNativeRiderSession(userId) {
  const secret = sessionSecret();
  if (!secret) return null;
  const payload = Buffer.from(JSON.stringify({
    userId,
    role: "rider",
    expiresAt: Math.floor(Date.now() / 1000) + SESSION_LIFETIME_SECONDS
  })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyNativeRiderSession(token) {
  const secret = sessionSecret();
  if (!secret || typeof token !== "string" || token.length > 2048) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (claims.role !== "rider" || typeof claims.userId !== "string" ||
        !Number.isInteger(claims.expiresAt) || claims.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

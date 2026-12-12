import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

function secret() {
  const value = process.env.DELIVERY_OTP_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) throw new Error("Delivery OTP encryption is not configured.");
  return value;
}

function encryptionKey() {
  return createHash("sha256").update(secret()).digest();
}

function otpHash(orderId, code) {
  return createHmac("sha256", secret()).update(`${orderId}:${code}`).digest("hex");
}

export function createDeliveryOtp(orderId) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return {
    code,
    hash: otpHash(orderId, code),
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64")
  };
}

export function readDeliveryOtp(orderId, stored) {
  if (!stored?.ciphertext || !stored?.iv || !stored?.tag) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(stored.iv, "base64"));
    decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(stored.ciphertext, "base64")),
      decipher.final()
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export function verifyDeliveryOtp(orderId, code, storedHash) {
  if (!/^\d{6}$/.test(String(code || "")) || typeof storedHash !== "string") return false;
  const expected = Buffer.from(storedHash, "hex");
  const actual = Buffer.from(otpHash(orderId, code), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

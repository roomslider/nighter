import test from "node:test";
import assert from "node:assert/strict";
import { createDeliveryOtp, readDeliveryOtp, verifyDeliveryOtp } from "./delivery-otp.js";

test("delivery OTP is encrypted for customer/admin display and verified by hash", () => {
  process.env.DELIVERY_OTP_SECRET = "unit-test-secret";
  const otp = createDeliveryOtp("order-id");
  assert.match(otp.code, /^\d{6}$/);
  assert.notEqual(otp.ciphertext, otp.code);
  assert.equal(readDeliveryOtp("order-id", otp), otp.code);
  assert.equal(verifyDeliveryOtp("order-id", otp.code, otp.hash), true);
  assert.equal(verifyDeliveryOtp("other-order", otp.code, otp.hash), false);
  assert.equal(verifyDeliveryOtp("order-id", "bad", otp.hash), false);
});

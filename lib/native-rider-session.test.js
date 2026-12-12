import test from "node:test";
import assert from "node:assert/strict";
import { issueNativeRiderSession, verifyNativeRiderSession } from "./native-rider-session.js";

test("native tracking session is scoped to rider presence and expires", () => {
  process.env.NATIVE_RIDER_SESSION_SECRET = "test-only-native-session-secret-long-enough";
  const token = issueNativeRiderSession("rider-123");
  assert.ok(token);
  const session = verifyNativeRiderSession(token);
  assert.equal(session.userId, "rider-123");
  assert.equal(session.role, "rider");
  assert.ok(session.expiresAt > Math.floor(Date.now() / 1000));
  assert.equal(verifyNativeRiderSession(`${token.slice(0, -1)}x`), null);
});

test("native tracking sessions cannot be issued without a server secret", () => {
  delete process.env.NATIVE_RIDER_SESSION_SECRET;
  assert.equal(issueNativeRiderSession("rider-123"), null);
});

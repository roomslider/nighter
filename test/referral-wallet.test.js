import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeReferralCode,
  normalizeUsername,
  walletCreditForOrder
} from "../lib/referral-wallet.js";

test("usernames normalize case and enforce the immutable username format", () => {
  assert.equal(normalizeUsername("  Nighter_42 "), "nighter_42");
  assert.equal(normalizeUsername("ab"), "");
  assert.equal(normalizeUsername("user.name"), "");
  assert.equal(normalizeUsername("a".repeat(25)), "");
});

test("referral codes normalize and reject malformed input", () => {
  assert.equal(normalizeReferralCode("  night123 "), "NIGHT123");
  assert.equal(normalizeReferralCode("bad-code"), "");
  assert.equal(normalizeReferralCode(""), "");
});

test("wallet credit is capped by both the available balance and order total", () => {
  assert.equal(walletCreditForOrder(90, 120), 90);
  assert.equal(walletCreditForOrder(200, 120), 120);
  assert.equal(walletCreditForOrder(-1, 120), 0);
  assert.equal(walletCreditForOrder(100, 0), 0);
});

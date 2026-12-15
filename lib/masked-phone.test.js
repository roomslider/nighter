import assert from "node:assert/strict";
import test from "node:test";
import { maskPhoneSuffix } from "./masked-phone.js";

test("keeps only the final four digits of a formatted phone number", () => {
  assert.equal(maskPhoneSuffix("+91 98765-43210"), "•••• 3210");
});

test("does not expose short or missing phone values", () => {
  assert.equal(maskPhoneSuffix("123"), "••••");
  assert.equal(maskPhoneSuffix(""), "••••");
});

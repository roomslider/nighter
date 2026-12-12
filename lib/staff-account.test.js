import assert from "node:assert/strict";
import test from "node:test";
import { validateStaffAccountInput } from "./staff-account.js";

test("validates and normalizes new kitchen and rider accounts", () => {
  assert.deepEqual(
    validateStaffAccountInput({
      email: "  Kitchen@Example.com ",
      password: "a-secure-test-password",
      role: "kitchen"
    }),
    {
      value: {
        email: "kitchen@example.com",
        password: "a-secure-test-password",
        role: "kitchen"
      }
    }
  );
  assert.equal(
    validateStaffAccountInput({
      email: "rider@example.com",
      password: "another-test-password",
      role: "rider"
    }).value.role,
    "rider"
  );
});

test("rejects invalid emails, roles, and short passwords", () => {
  assert.match(validateStaffAccountInput({
    email: "not-an-email",
    password: "long-enough-password",
    role: "kitchen"
  }).error, /valid email/i);
  assert.match(validateStaffAccountInput({
    email: "admin@example.com",
    password: "long-enough-password",
    role: "admin"
  }).error, /kitchen or rider/i);
  assert.match(validateStaffAccountInput({
    email: "rider@example.com",
    password: "short",
    role: "rider"
  }).error, /at least 8/i);
});

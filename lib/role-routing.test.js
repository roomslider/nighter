import assert from "node:assert/strict";
import test from "node:test";
import { dashboardPathForRole, landingPathForSession, safeLoginReturnPath } from "./role-routing.js";

test("routes each Nighters role to its own app area", () => {
  assert.equal(dashboardPathForRole("customer"), "/account");
  assert.equal(dashboardPathForRole("kitchen"), "/kitchen");
  assert.equal(dashboardPathForRole("rider"), "/rider");
  assert.equal(dashboardPathForRole("admin"), "/admin");
});

test("keeps the requested fallback for accounts without an assigned role", () => {
  assert.equal(landingPathForSession({ user: { app_metadata: {} } }, "/account"), "/account");
  assert.equal(landingPathForSession(null, "/login"), "/login");
});

test("sends customers to the requested page after sign-in", () => {
  assert.equal(
    landingPathForSession({ user: { app_metadata: { role: "customer" } } }, "/"),
    "/"
  );
  assert.equal(
    landingPathForSession({ user: { app_metadata: { role: "customer" } } }, "/cart?checkout=1"),
    "/cart?checkout=1"
  );
});

test("accepts only safe in-app sign-in return paths", () => {
  const origin = "https://nighters.in";
  assert.equal(safeLoginReturnPath("/cart?checkout=1", origin), "/cart?checkout=1");
  assert.equal(safeLoginReturnPath("https://evil.example/steal", origin), "/");
  assert.equal(safeLoginReturnPath("//evil.example/steal", origin), "/");
  assert.equal(safeLoginReturnPath("/login?next=/cart", origin), "/");
  assert.equal(safeLoginReturnPath("/api/orders", origin), "/");
});

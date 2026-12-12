import assert from "node:assert/strict";
import test from "node:test";
import { dashboardPathForRole, landingPathForSession } from "./role-routing.js";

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

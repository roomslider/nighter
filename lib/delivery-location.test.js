import test from "node:test";
import assert from "node:assert/strict";
import {
  getDefaultDeliveryAddress,
  hasValidDeliveryCoordinates,
  requiresDeliveryLocation
} from "./delivery-location.js";

test("requires a saved delivery location for customer and unassigned accounts", () => {
  assert.equal(requiresDeliveryLocation("customer"), true);
  assert.equal(requiresDeliveryLocation(null), true);
  assert.equal(requiresDeliveryLocation("admin"), false);
  assert.equal(requiresDeliveryLocation("rider"), false);
});

test("accepts only valid coordinate pairs", () => {
  assert.equal(hasValidDeliveryCoordinates({ latitude: 22.7, longitude: 75.8 }), true);
  assert.equal(hasValidDeliveryCoordinates({ latitude: 91, longitude: 75.8 }), false);
  assert.equal(hasValidDeliveryCoordinates({ latitude: 22.7, longitude: "75.8" }), false);
});

test("finds a complete default address with GPS coordinates", () => {
  const saved = getDefaultDeliveryAddress([
    { isDefault: true, house: "12", area: "Vijay Nagar" },
    { isDefault: false, house: "4", area: "Palasia", latitude: 22.7, longitude: 75.8 },
    { isDefault: true, house: "4B", area: "Palasia", latitude: 22.7, longitude: 75.8 }
  ]);
  assert.equal(saved.house, "4B");
  assert.equal(getDefaultDeliveryAddress([{ isDefault: true, house: "12", area: "Vijay Nagar" }]), null);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  DELIVERY_RADIUS_KM,
  deliveryConfigFromSettings,
  isDeliveryAvailable
} from "./delivery-config.js";

test("delivery settings use configured coordinates and radius", () => {
  assert.deepEqual(deliveryConfigFromSettings({
    kitchen_latitude: 22.7,
    kitchen_longitude: 75.9,
    delivery_radius_km: 8
  }), {
    hub: { latitude: 22.7, longitude: 75.9 },
    radiusKm: 8
  });
});

test("invalid or absent delivery settings fall back to the existing hub and radius", () => {
  const config = deliveryConfigFromSettings({
    kitchen_latitude: null,
    kitchen_longitude: 181,
    delivery_radius_km: 51
  });

  assert.equal(config.radiusKm, DELIVERY_RADIUS_KM);
  assert.notEqual(config.hub.latitude, 0);
  assert.notEqual(config.hub.longitude, 181);
});

test("delivery availability uses the configured radius and rejects invalid coordinates", () => {
  const hub = { latitude: 22, longitude: 75 };
  assert.equal(isDeliveryAvailable({ latitude: 22.05, longitude: 75 }, hub, 6), true);
  assert.equal(isDeliveryAvailable({ latitude: 22.1, longitude: 75 }, hub, 6), false);
  assert.equal(isDeliveryAvailable({ latitude: 91, longitude: 75 }, hub, 6), false);
});

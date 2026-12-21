import test from "node:test";
import assert from "node:assert/strict";

import {
  deliveryFeeForSubtotal,
  deliveryPricingFromSettings,
  DELIVERY_FEE_INR,
  FREE_DELIVERY_THRESHOLD_INR,
  HANDLING_CHARGE_INR
} from "../lib/order-pricing.js";

test("delivery pricing waives the fee at the configured subtotal threshold", () => {
  assert.equal(FREE_DELIVERY_THRESHOLD_INR, 199);
  assert.equal(DELIVERY_FEE_INR, 29);
  assert.equal(deliveryFeeForSubtotal(198), 29);
  assert.equal(deliveryFeeForSubtotal(199), 0);
});

test("delivery and handling charges use the admin settings", () => {
  const settings = deliveryPricingFromSettings({
    free_delivery_threshold_inr: 250,
    delivery_fee_inr: 35,
    handling_charge_inr: 12
  });

  assert.equal(deliveryFeeForSubtotal(249, settings), 35);
  assert.equal(deliveryFeeForSubtotal(250, settings), 0);
  assert.equal(settings.handlingChargeInr, 12);
});

test("zero free-delivery threshold disables delivery fees and invalid settings fall back", () => {
  assert.equal(
    deliveryFeeForSubtotal(0, {
      freeDeliveryThresholdInr: 0,
      deliveryFeeInr: 40
    }),
    0
  );
  assert.deepEqual(
    deliveryPricingFromSettings({
      freeDeliveryThresholdInr: -1,
      deliveryFeeInr: 100001,
      handlingChargeInr: "invalid"
    }),
    {
      freeDeliveryThresholdInr: FREE_DELIVERY_THRESHOLD_INR,
      deliveryFeeInr: DELIVERY_FEE_INR,
      handlingChargeInr: HANDLING_CHARGE_INR
    }
  );
});

test("delivery fee calculation rejects invalid item subtotals", () => {
  assert.throws(() => deliveryFeeForSubtotal(-1), TypeError);
  assert.throws(() => deliveryFeeForSubtotal(1.5), TypeError);
});

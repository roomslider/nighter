import test from "node:test";
import assert from "node:assert/strict";
import {
  displayPriceForBase,
  markupForBasePrice,
  orderEarnings,
  orderEarningsForItems
} from "./order-pricing.js";

test("supports fixed and percentage markup with rupee rounding", () => {
  assert.equal(displayPriceForBase(100, { markupType: "fixed", markupValue: 12 }), 112);
  assert.equal(markupForBasePrice(101, { markupType: "percent", markupValue: 10 }), 10);
  assert.equal(displayPriceForBase(null), null);
});

test("per-item exempt pricing reconciles customer total and settlement split", () => {
  const earnings = orderEarningsForItems([
    {
      quantity: 1,
      base_unit_price_inr: 400,
      markup_unit_price_inr: 80,
      base_line_total_inr: 400,
      markup_line_total_inr: 80
    },
    {
      quantity: 1,
      base_unit_price_inr: 20,
      markup_unit_price_inr: 0,
      base_line_total_inr: 20,
      markup_line_total_inr: 0,
      commission_exempt: true
    }
  ], 30, 50);
  assert.deepEqual(earnings, {
    commissionInr: 120,
    kitchenEarningInr: 300,
    riderEarningInr: 100,
    platformEarningInr: 100,
    baseSubtotalInr: 420,
    markupInr: 80
  });
  assert.equal(earnings.baseSubtotalInr + earnings.markupInr, 500);
});

test("rounds commission after aggregating taxable item base prices", () => {
  const earnings = orderEarningsForItems([
    { quantity: 1, base_unit_price_inr: 1 },
    { quantity: 1, base_unit_price_inr: 1 },
    { quantity: 1, base_unit_price_inr: 1 },
    { quantity: 1, base_unit_price_inr: 1 }
  ], 30, 50);
  assert.equal(earnings.commissionInr, 1);
});

test("splits commission and markup while leaving kitchen its base less commission", () => {
  assert.deepEqual(orderEarnings(1000, 100), {
    commissionInr: 300,
    kitchenEarningInr: 700,
    riderEarningInr: 200,
    platformEarningInr: 200
  });
  assert.deepEqual(orderEarnings(1000, 100, 30, 0), {
    commissionInr: 300,
    kitchenEarningInr: 700,
    riderEarningInr: 0,
    platformEarningInr: 400
  });
});

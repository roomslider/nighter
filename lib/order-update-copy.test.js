import assert from "node:assert/strict";
import test from "node:test";
import { getCompactOrderTimeline, getOrderUpdateCopy } from "./order-update-copy.js";

test("customer copy groups detailed preparation and delivery statuses", () => {
  assert.equal(getOrderUpdateCopy("placed").label, "Order received");
  assert.equal(getOrderUpdateCopy("preparing").label, "In progress");
  assert.equal(getOrderUpdateCopy("out_for_delivery").label, "In progress");
  assert.equal(getOrderUpdateCopy("delivered").label, "Delivered");
});

test("customer timeline keeps only the latest update for each broad stage", () => {
  const timeline = getCompactOrderTimeline([
    { status: "ready", created_at: "2026-05-01T10:02:00.000Z" },
    { status: "delivered", created_at: "2026-05-01T10:10:00.000Z" },
    { status: "placed", created_at: "2026-05-01T10:00:00.000Z" },
    { status: "preparing", created_at: "2026-05-01T10:01:00.000Z" }
  ]);

  assert.deepEqual(timeline.map(({ copy }) => copy.label), [
    "Order received",
    "In progress",
    "Delivered"
  ]);
  assert.equal(timeline[1].event.status, "ready");
});

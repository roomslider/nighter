import assert from "node:assert/strict";
import test from "node:test";
import { normalizeHomeAd } from "./home-ads.js";

const validAd = {
  title: "Late-night combo",
  description: "A delicious meal for tonight.",
  actionType: "menu_category",
  actionLabel: "View combos",
  actionValue: "Combos",
  position: 2
};

test("normalizes a valid menu-category home ad", () => {
  const result = normalizeHomeAd(validAd);
  assert.equal(result.error, undefined);
  assert.deepEqual(result.data, {
    title: "Late-night combo",
    description: "A delicious meal for tonight.",
    image_url: null,
    action_type: "menu_category",
    action_label: "View combos",
    action_value: "Combos",
    active: true,
    position: 2
  });
});

test("accepts a safe Cloudinary image URL and valid external link", () => {
  const result = normalizeHomeAd({
    ...validAd,
    imageUrl: "https://res.cloudinary.com/demo/image/upload/ad.jpg",
    actionType: "external_url",
    actionValue: "https://example.com/menu"
  }, { cloudName: "demo" });
  assert.equal(result.error, undefined);
  assert.equal(result.data.image_url, "https://res.cloudinary.com/demo/image/upload/ad.jpg");
  assert.equal(result.data.action_value, "https://example.com/menu");
});

test("rejects foreign image hosts and unsafe action links", () => {
  assert.match(
    normalizeHomeAd({ ...validAd, imageUrl: "https://example.com/ad.jpg" }, { cloudName: "demo" }).error,
    /Cloudinary/
  );
  assert.match(
    normalizeHomeAd({
      ...validAd,
      actionType: "external_url",
      actionValue: "javascript:alert(1)"
    }).error,
    /HTTP or HTTPS/
  );
});

test("requires button copy when a card has an action", () => {
  const result = normalizeHomeAd({ ...validAd, actionLabel: " " });
  assert.match(result.error, /Button text/);
});

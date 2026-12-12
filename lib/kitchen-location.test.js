import test from "node:test";
import assert from "node:assert/strict";
import { getKitchenLocation } from "./kitchen-location.js";

function settingsClient(data) {
  return {
    from() {
      return {
        select() {
          return {
            in: async () => ({ data, error: null })
          };
        }
      };
    }
  };
}

test("admin-configured kitchen coordinates take precedence over environment defaults", async () => {
  const result = await getKitchenLocation(settingsClient([
    { key: "kitchen_latitude", value: 19.076 },
    { key: "kitchen_longitude", value: 72.8777 }
  ]));
  assert.deepEqual(result, { latitude: 19.076, longitude: 72.8777 });
});

test("missing and out-of-range kitchen settings fall back to valid defaults", async () => {
  const result = await getKitchenLocation(settingsClient([
    { key: "kitchen_latitude", value: 91 },
    { key: "kitchen_longitude", value: null }
  ]));
  assert.deepEqual(result, { latitude: 22.6952336, longitude: 75.8658768 });
});

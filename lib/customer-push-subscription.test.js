import assert from "node:assert/strict";
import test from "node:test";
import { saveCustomerPushSubscription } from "./customer-push.js";

test("saving a push endpoint assigns it to the currently authenticated customer", async () => {
  const calls = [];
  const supabase = {
    from(table) {
      assert.equal(table, "customer_push_subscriptions");
      return {
        async upsert(row, options) {
          calls.push({ row, options });
          return { error: null };
        }
      };
    }
  };
  const subscription = {
    endpoint: "https://push.example/subscription",
    keys: { p256dh: "public-key", auth: "auth-key" }
  };

  await saveCustomerPushSubscription(supabase, "current-customer", subscription);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].row.user_id, "current-customer");
  assert.equal(calls[0].row.endpoint, subscription.endpoint);
  assert.deepEqual(calls[0].row.subscription, subscription);
  assert.deepEqual(calls[0].options, { onConflict: "endpoint" });
});

test("push subscription storage errors are not hidden", async () => {
  const storageError = new Error("storage unavailable");
  const supabase = {
    from() {
      return {
        async upsert() {
          return { error: storageError };
        }
      };
    }
  };

  await assert.rejects(
    saveCustomerPushSubscription(supabase, "current-customer", {
      endpoint: "https://push.example/subscription",
      keys: { p256dh: "public-key", auth: "auth-key" }
    }),
    storageError
  );
});

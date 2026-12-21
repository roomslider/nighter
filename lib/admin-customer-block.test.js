import assert from "node:assert/strict";
import test from "node:test";
import { handleAdminCustomerBlock } from "./admin-customer-block.js";

const customerId = "10000000-0000-4000-8000-000000000001";

function request(input) {
  return new Request("https://example.test/api/admin/customers", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input)
  });
}

function dependencies({ user, updateError } = {}) {
  const calls = [];
  return {
    calls,
    requireAdmin: async () => ({ user: { id: "admin-id" } }),
    getSupabaseAdmin: () => ({
      auth: {
        admin: {
          async getUserById(id) {
            calls.push({ method: "getUserById", id });
            return { data: { user: user || {
              id: customerId,
              app_metadata: { role: "customer" }
            } }, error: null };
          },
          async updateUserById(id, attributes) {
            calls.push({ method: "updateUserById", id, attributes });
            return updateError
              ? { data: null, error: updateError }
              : { data: { user: {
                  id,
                  app_metadata: attributes.app_metadata,
                  banned_until: "2126-12-18T12:15:00.000Z"
                } }, error: null };
          }
        }
      }
    })
  };
}

test("customer block requires an admin before reading or updating Auth", async () => {
  const deps = dependencies();
  deps.requireAdmin = async () => ({
    response: Response.json({ error: "Admin access required." }, { status: 403 })
  });

  const response = await handleAdminCustomerBlock(request({
    customerId,
    action: "block"
  }), deps);

  assert.equal(response.status, 403);
  assert.deepEqual(deps.calls, []);
});

test("customer block rejects invalid identifiers and actions before database access", async () => {
  const deps = dependencies();
  const invalidId = await handleAdminCustomerBlock(request({
    customerId: "not-an-id",
    action: "block"
  }), deps);
  const invalidAction = await handleAdminCustomerBlock(request({
    customerId,
    action: "delete"
  }), deps);

  assert.equal(invalidId.status, 400);
  assert.equal(invalidAction.status, 400);
  assert.deepEqual(deps.calls, []);
});

test("customer block bans sign-in and records trusted block metadata", async () => {
  const deps = dependencies();
  const response = await handleAdminCustomerBlock(request({
    customerId,
    action: "block"
  }), deps);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    customer: {
      id: customerId,
      isBlocked: true,
      bannedUntil: "2126-12-18T12:15:00.000Z"
    }
  });
  assert.deepEqual(deps.calls[1], {
    method: "updateUserById",
    id: customerId,
    attributes: {
      ban_duration: "876000h",
      app_metadata: {
        role: "customer",
        nighters_customer_blocked: true
      }
    }
  });
});

test("customer block reports Auth update failure without a success response", async () => {
  const deps = dependencies({ updateError: new Error("Auth unavailable") });
  const response = await handleAdminCustomerBlock(request({
    customerId,
    action: "block"
  }), deps);

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Could not update customer access." });
});

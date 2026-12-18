import assert from "node:assert/strict";
import test from "node:test";
import { POST as postAdminMenu } from "../app/api/admin/menu/route.js";
import { handleCreateAdminMenuItem } from "./admin-menu.js";

const validInput = {
  name: "  Chicken Roll ",
  category: "  Rolls ",
  basePriceInr: 100,
  customerPriceInr: 125
};

function makeRequest(input, authorization = "Bearer admin-token") {
  return new Request("http://localhost/api/admin/menu", {
    method: "POST",
    headers: {
      ...(authorization ? { authorization } : {}),
      "content-type": "application/json"
    },
    body: JSON.stringify(input)
  });
}

function makeSupabase({ position = 6, insertError = null } = {}) {
  const calls = [];
  const supabase = {
    from(table) {
      assert.equal(table, "menu_items");
      const builder = {
        select(columns) {
          this.columns = columns;
          return this;
        },
        order(column, options) {
          this.orderBy = { column, options };
          return this;
        },
        limit(count) {
          this.limitCount = count;
          return this;
        },
        async maybeSingle() {
          calls.push({ type: "position-query", columns: this.columns });
          return { data: position === null ? null : { position }, error: null };
        },
        insert(row) {
          this.row = row;
          calls.push({ type: "insert", row });
          return this;
        },
        async single() {
          return insertError
            ? { data: null, error: insertError }
            : { data: this.row, error: null };
        }
      };
      return builder;
    }
  };
  return { supabase, calls };
}

function makeRequireAdmin() {
  return async (request) => {
    const authorization = request.headers.get("authorization");
    if (authorization === "Bearer admin-token") return { user: { id: "admin-id" } };
    return {
      response: Response.json(
        { error: authorization ? "Admin access required." : "Sign in to continue." },
        { status: authorization ? 403 : 401 }
      )
    };
  };
}

test("admin authorization blocks unauthenticated and non-admin requests before database access", async () => {
  let adminClientCreated = false;
  const handlerDependencies = {
    requireAdmin: makeRequireAdmin(),
    getSupabaseAdmin() {
      adminClientCreated = true;
      throw new Error("Must not create a database client.");
    }
  };

  const unauthenticated = await postAdminMenu(
    makeRequest(validInput, null),
  );
  const nonAdmin = await handleCreateAdminMenuItem(
    makeRequest(validInput, "Bearer customer-token"),
    handlerDependencies
  );

  assert.equal(unauthenticated.status, 401);
  assert.equal(nonAdmin.status, 403);
  assert.equal(adminClientCreated, false);
});

test("rejects invalid menu item fields without touching storage", async () => {
  let adminClientCreated = false;
  const handlerDependencies = {
    requireAdmin: makeRequireAdmin(),
    getSupabaseAdmin() {
      adminClientCreated = true;
      throw new Error("Must not create a database client.");
    }
  };

  const invalidName = await handleCreateAdminMenuItem(
    makeRequest({ ...validInput, name: "  " }),
    handlerDependencies
  );
  const invalidPrice = await handleCreateAdminMenuItem(
    makeRequest({ ...validInput, customerPriceInr: 99 }),
    handlerDependencies
  );
  const nullCustomerPrice = await handleCreateAdminMenuItem(
    makeRequest({ ...validInput, customerPriceInr: null }),
    handlerDependencies
  );

  assert.equal(invalidName.status, 400);
  assert.equal(invalidPrice.status, 400);
  assert.equal(nullCustomerPrice.status, 400);
  assert.equal(adminClientCreated, false);
});

test("creates a menu item with the Flutter contract and returns it as item", async () => {
  const { supabase, calls } = makeSupabase();
  const response = await handleCreateAdminMenuItem(makeRequest(validInput), {
    requireAdmin: makeRequireAdmin(),
    getSupabaseAdmin: () => supabase
  });
  const body = await response.json();
  const inserted = calls.find((call) => call.type === "insert")?.row;

  assert.equal(response.status, 201);
  assert.deepEqual(body.item, inserted);
  assert.equal(body.item.name, "Chicken Roll");
  assert.equal(body.item.category, "Rolls");
  assert.equal(body.item.price_inr, 100);
  assert.equal(body.item.base_price_inr, 100);
  assert.equal(body.item.display_price_inr, 125);
  assert.equal(body.item.position, 7);
  assert.equal(body.item.active, true);
  assert.match(body.item.id, /^[\da-f-]{36}$/i);
});

test("returns an explicit failure when menu storage rejects creation", async () => {
  const { supabase } = makeSupabase({ insertError: new Error("storage unavailable") });
  const response = await handleCreateAdminMenuItem(makeRequest(validInput), {
    requireAdmin: makeRequireAdmin(),
    getSupabaseAdmin: () => supabase
  });

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Could not create this menu item." });
});

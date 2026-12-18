import assert from "node:assert/strict";
import test from "node:test";
import { hasActiveCustomerBlock, requireAdmin } from "./auth.js";

const originalFetch = globalThis.fetch;
const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function installAuthFetch(expectedToken) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  globalThis.fetch = async (input, init) => {
    assert.equal(new URL(input).pathname, "/auth/v1/user");
    assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${expectedToken}`);
    return Response.json({
      id: "admin-id",
      app_metadata: { role: "admin" },
      user_metadata: {}
    });
  };
}

function restoreAuthEnvironment() {
  globalThis.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
  if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
}

test("admin authorization accepts a trusted bearer-token session", async () => {
  installAuthFetch("bearer-token");
  try {
    const result = await requireAdmin(new Request("https://example.test/api/admin", {
      headers: { authorization: "Bearer bearer-token" }
    }));
    assert.equal(result.user.id, "admin-id");
  } finally {
    restoreAuthEnvironment();
  }
});

test("admin authorization preserves a trusted web cookie session", async () => {
  installAuthFetch("cookie-token");
  const session = {
    access_token: "cookie-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: "refresh-token",
    user: { id: "admin-id", app_metadata: { role: "admin" }, user_metadata: {} }
  };
  const cookie = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  try {
    const result = await requireAdmin(new Request("https://example.test/api/admin", {
      headers: { cookie: `sb-project-auth-token=${cookie}` }
    }));
    assert.equal(result.user.id, "admin-id");
  } finally {
    restoreAuthEnvironment();
  }
});

test("customer block state is read only from trusted app metadata", () => {
  assert.equal(hasActiveCustomerBlock({ app_metadata: { nighters_customer_blocked: true } }), true);
  assert.equal(hasActiveCustomerBlock({ app_metadata: { nighters_customer_blocked: false } }), false);
  assert.equal(hasActiveCustomerBlock({ user_metadata: { nighters_customer_blocked: true } }), false);
});

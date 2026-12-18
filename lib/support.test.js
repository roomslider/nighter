import assert from "node:assert/strict";
import test from "node:test";
import {
  createSupportTicket,
  postSupportTicketMessage,
  validateSupportMessage,
  validateSupportSubject
} from "./support.js";

test("support content validation enforces the Flutter limits", () => {
  assert.equal(validateSupportSubject("  Help "), true);
  assert.equal(validateSupportSubject(" "), false);
  assert.equal(validateSupportSubject("x".repeat(121)), false);
  assert.equal(validateSupportMessage("a"), true);
  assert.equal(validateSupportMessage(" "), false);
  assert.equal(validateSupportMessage("x".repeat(2001)), false);
});

test("support creation uses the atomic RPC and preserves the Flutter ticket contract", async () => {
  const calls = [];
  const result = await createSupportTicket({
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: { ticket: { id: "ticket-id" } }, error: null };
    }
  }, {
    customerId: "customer-id",
    subject: " Help ",
    body: " Message ",
    orderId: null
  });

  assert.deepEqual(result, { ticket: { id: "ticket-id" } });
  assert.deepEqual(calls, [{
    name: "create_support_ticket",
    args: {
      p_customer_id: "customer-id",
      p_subject: "Help",
      p_body: "Message",
      p_order_id: null
    }
  }]);
});

test("support RPC failures are surfaced rather than reported as success", async () => {
  await assert.rejects(() => postSupportTicketMessage({
    async rpc() {
      return { data: null, error: new Error("storage unavailable") };
    }
  }, {
    ticketId: "ticket-id",
    senderId: "admin-id",
    senderRole: "admin",
    body: "Reply"
  }), /storage unavailable/);
});

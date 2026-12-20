import test from "node:test";
import assert from "node:assert/strict";

import { apiCorsHeaders } from "./api-cors.js";

test("allows local Flutter web and Nighters production origins", () => {
  for (const origin of [
    "http://localhost:8765",
    "http://127.0.0.1:8080",
    "https://www.nighters.in"
  ]) {
    const headers = apiCorsHeaders(origin);
    assert.equal(headers?.["Access-Control-Allow-Origin"], origin);
    assert.match(headers?.["Access-Control-Allow-Methods"], /OPTIONS/);
    assert.match(headers?.["Access-Control-Allow-Headers"], /Authorization/);
  }
});

test("rejects untrusted and malformed origins", () => {
  for (const origin of [
    "https://attacker.example",
    "http://localhost.attacker.example:8765",
    "https://localhost:8765",
    "null",
    ""
  ]) {
    assert.equal(apiCorsHeaders(origin), null);
  }
});

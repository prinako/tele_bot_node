import { test, after } from "node:test";
import assert from "node:assert/strict";
import { claimReminder, releaseReminder } from "../src/api/backendClient.js";

const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });

// Task 14: the bot's reminder-history calls match the backend contract.
function backend(responses) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ path: new URL(url).pathname, method: init.method, body: init.body && JSON.parse(init.body), auth: init.headers.Authorization });
    const { status, body } = responses.shift();
    return { ok: status < 400, status, json: async () => { if (body === undefined) throw new SyntaxError("no body"); return body; } };
  };
  return calls;
}

test("claim posts today's date and lead time; 201 claimed -> true, 200 not claimed -> false", async () => {
  const calls = backend([{ status: 201, body: { claimed: true } }, { status: 200, body: { claimed: false } }]);
  assert.equal(await claimReminder("bill-1", "2026-11-29", 0), true);
  assert.equal(await claimReminder("bill-1", "2026-11-29", 0), false);
  assert.deepEqual(calls[0].body, { reminderDate: "2026-11-29", daysLeft: 0 });
  assert.equal(calls[0].path, "/api/agenda/bill-1/reminders");
  assert.equal(calls[0].method, "POST");
  assert.match(calls[0].auth, /^Bearer /, "service credential, no delegated user (scheduler)");
});

test("claim errors propagate so the scheduler can skip the send", async () => {
  backend([{ status: 403, body: { error: "Telegram identity required" } }]);
  await assert.rejects(claimReminder("bill-1", "2026-11-29", 0), { status: 403 });
});

test("release deletes the claim and accepts an empty 204 response", async () => {
  const calls = backend([{ status: 204 }]);
  await releaseReminder("bill-1", "2026-11-29");
  assert.deepEqual([calls[0].method, calls[0].path], ["DELETE", "/api/agenda/bill-1/reminders/2026-11-29"]);
});

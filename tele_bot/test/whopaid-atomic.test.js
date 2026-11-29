import { test, after } from "node:test";
import assert from "node:assert/strict";
import SomeonePaid from "../src/agendas/someone_paid.js";

const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });

// Task 4 (docs/codebase-analysis-tasks.md): "Confirmar" in /whopaid must save
// all member states in ONE request, so the backend can apply them atomically.
const bill = {
  _id: "bill-1", id: "bill-1", title: "Luz", amount: "10.00", date: "01/12/2026", description: "T",
  bank: "Inter", pix: "k", chatId: -10, senderId: 123,
  members: [
    { telegramId: 123, displayName: "Ana", isResponsible: true, isPaid: false },
    { telegramId: 456, displayName: "Bob", isResponsible: true, isPaid: false },
    { telegramId: 789, displayName: "Not on bill", isResponsible: false, isPaid: false },
  ],
};

function fixture({ failPatch = false } = {}) {
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    requests.push({ path, method: init.method || "GET", body: init.body && JSON.parse(init.body) });
    if (init.method === "PATCH" && failPatch) {
      return { ok: false, status: 400, json: async () => ({ error: "Every payment must target a responsible member of this bill" }) };
    }
    let data = bill;
    if (path === "/api/auth/me") data = { role: "user" };
    else if (path.startsWith("/api/agenda/user/")) data = [bill]; // the user's pending-bill list
    else if (path.startsWith("/api/bot-installations/")) data = {};
    return { ok: true, status: 200, json: async () => data };
  };
  const sent = [];
  const bot = {
    async sendMessage(chatId, text) { sent.push(text); return { message_id: 9 }; },
    async editMessageText() {},
    async editMessageReplyMarkup() {},
    async answerCallbackQuery() {},
  };
  return { flow: new SomeonePaid(bot), requests, sent };
}

const message = { chat: { id: -10 }, message_id: 9 };
const press = (flow, data) => flow.handleCallback({ data, message, from: { id: 123 } });

async function confirm(f) {
  await f.flow.addWhoPaid({ chat: { id: -10 }, from: { id: 123 } }); // 123 is the creator
  await press(f.flow, "someonePaid_bill-1");
  await press(f.flow, "member_456"); // Bob -> paid
  return press(f.flow, "done");
}

test("Confirmar sends one atomic request listing every responsible member", async () => {
  const f = fixture();
  assert.equal(await confirm(f), true);
  const patches = f.requests.filter((r) => r.method === "PATCH");
  assert.equal(patches.length, 1, "exactly one write request");
  assert.equal(patches[0].path, "/api/agenda/bill-1/members");
  assert.deepEqual(patches[0].body, { payments: [
    { telegramId: 123, isPaid: false },
    { telegramId: 456, isPaid: true },
  ] }, "non-responsible members are not sent");
});

test("a rejected batch reports the error and sends no announcement", async () => {
  const f = fixture({ failPatch: true });
  assert.equal(await confirm(f), true);
  assert.equal(f.requests.filter((r) => r.method === "PATCH").length, 1);
  // sent[0] is the initial "select a bill" prompt; after it, only the error reply
  // (no bill announcement in the group's paid topic).
  assert.deepEqual(f.sent.slice(1), ["Ocorreu um erro ao atualizar a fatura. Por favor, tente novamente."]);
});

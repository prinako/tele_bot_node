import { test, after } from "node:test";
import assert from "node:assert/strict";
import { ConversationFlows } from "../src/state/memoryState.js";
import SomeonePaid from "../src/agendas/someone_paid.js";
import Paid from "../src/agendas/paid.js";

const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });

// Task 2 (docs/codebase-analysis-tasks.md): with no pending bills, /whopaid and
// /pagou must tell the user and end the flow instead of leaving it open.
function fixture(bills) {
  globalThis.fetch = async (url) => {
    const path = new URL(url).pathname;
    const data = path === "/api/auth/me" ? { role: "user" } : bills;
    return { ok: true, json: async () => data };
  };
  const sent = [];
  const bot = {
    async sendMessage(chatId, text, options = {}) { sent.push({ chatId, text, options }); return { message_id: sent.length }; },
    async editMessageText() {},
    async editMessageReplyMarkup() {},
    async answerCallbackQuery() {},
  };
  return { flows: new ConversationFlows(bot), sent };
}

const msg = { chat: { id: -10 }, from: { id: 123 }, message_thread_id: 7 };

for (const [command, Type, begin] of [
  ["/whopaid", SomeonePaid, (flow) => flow.addWhoPaid(msg)],
  ["/pagou", Paid, (flow) => flow.paid(msg)],
]) {
  test(`${command} with no pending bills replies and ends the flow`, async () => {
    const f = fixture([]);
    await f.flows.start(msg, (bot) => new Type(bot), begin);
    assert.equal(f.sent.length, 1);
    assert.equal(f.sent[0].text, "Voce nao tem nenhuma fatura encontrada");
    assert.equal(f.sent[0].options.message_thread_id, 7, "reply stays in the user's topic");
    assert.equal(f.flows.entries.size, 0, "no flow is left open");
  });
}

test("/whopaid with a pending bill still shows the bill keyboard and keeps the flow", async () => {
  const f = fixture([{ _id: "bill-1", title: "Luz", date: "01/12/2026" }]);
  await f.flows.start(msg, (bot) => new SomeonePaid(bot), (flow) => flow.addWhoPaid(msg));
  assert.equal(f.sent.length, 1);
  assert.ok(f.sent[0].options.reply_markup.inline_keyboard.flat().length > 0);
  assert.equal(f.flows.entries.size, 1);
});

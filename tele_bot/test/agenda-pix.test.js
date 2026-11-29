import { test, after } from "node:test";
import assert from "node:assert/strict";
import AgendaPayment from "../src/agendas/agenda_payment.js";

const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });

// Task 1 (docs/codebase-analysis-tasks.md): a saved PIX key containing "_"
// must reach the backend complete, not truncated at the first underscore.
for (const savedKey of ["joao_silva@x.com", "a_b_c_d", "plain-key"]) {
  test(`selecting saved PIX key "${savedKey}" stores the complete key on the bill`, async () => {
    const posts = [];
    globalThis.fetch = async (url, init = {}) => {
      const path = new URL(url).pathname;
      let data = {};
      if (path === "/api/pix") data = [{ id: "pix-1", bank: "Inter", pix: savedKey }];
      if (path === "/api/agenda" && init.method === "POST") {
        posts.push(JSON.parse(init.body));
        data = { title: "Test", amount: "10.00", date: "01/12/2026", description: "Test", bank: "Inter", pix: savedKey, chatId: -10, members: [] };
      }
      return { ok: true, json: async () => data };
    };
    const edits = [];
    const bot = {
      async sendMessage() { return { message_id: 1 }; },
      async editMessageText(text, options) { edits.push(options); },
      async editMessageReplyMarkup() {},
      async answerCallbackQuery() {},
    };
    const flow = new AgendaPayment(bot);
    flow.selectedChatId = -10;
    const message = { chat: { id: -10 }, message_id: 1 };

    await flow.handleKeyboard({ data: "bank_Inter", message, from: { id: 123 } });
    // Press the saved-key button exactly as the bot generated it.
    const button = edits.at(-1).reply_markup.inline_keyboard.flat()[0];
    await flow.handleKeyboard({ data: button.callback_data, message, from: { id: 123 } });
    assert.equal(flow.selectedPix, savedKey);

    await flow.sendFinalSummary(-10, undefined, 123, { id: 123 });
    assert.equal(posts[0].pix, savedKey);
  });
}

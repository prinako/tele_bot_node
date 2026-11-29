import { test, after } from "node:test";
import assert from "node:assert/strict";
import AgendaPayment from "../src/agendas/agenda_payment.js";
import AddPixToDB from "../src/agendas/add_pix_to_db.js";

const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });

// Task 11 (docs/codebase-analysis-tasks.md): over-long titles and PIX keys are
// re-asked in Portuguese at the step where they are typed, and never sent.
function fixture() {
  const posts = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    if (init.method === "POST") posts.push(path);
    const data = path === "/api/banks" ? [{ name: "Inter" }] : path === "/api/pix" && !init.method ? [] : {};
    return { ok: true, status: 201, json: async () => data };
  };
  const sent = [];
  const bot = {
    async sendMessage(_chat, text) { sent.push(text); return { message_id: 1 }; },
    async editMessageText() {}, async editMessageReplyMarkup() {}, async answerCallbackQuery() {},
  };
  return { bot, sent, posts };
}
const typed = (text) => ({ chat: { id: -10 }, from: { id: 123 }, text });
const press = (flow, data) => flow.handleCallback({ data, message: { chat: { id: -10 }, message_id: 1 }, from: { id: 123 } });

test("/agenda title: 101 characters is re-asked; 100 continues to the amount", async () => {
  const f = fixture();
  const flow = new AgendaPayment(f.bot);
  flow.stage = "title";
  await flow.handleResponse(typed("t".repeat(101)));
  assert.equal(flow.stage, "title");
  assert.equal(flow.selectedTitle, "");
  assert.match(f.sent.at(-1), /O título pode ter no máximo 100 caracteres/);
  await flow.handleResponse(typed("💡".repeat(100))); // 100 characters, 200 UTF-16 units
  assert.equal(flow.stage, "amount");
});

test("/agenda new PIX: 141 characters is re-asked without saving; 140 is saved", async () => {
  const f = fixture();
  const flow = new AgendaPayment(f.bot);
  flow.selectedChatId = -10;
  await press(flow, "bank_Inter");
  assert.equal(flow.stage, "newPix");
  await flow.handleResponse(typed("p".repeat(141)));
  assert.equal(flow.stage, "newPix");
  assert.deepEqual(f.posts, [], "nothing sent to the backend");
  assert.match(f.sent.at(-1), /A chave PIX pode ter no máximo 140 caracteres/);
  await flow.handleResponse(typed("p".repeat(140)));
  assert.deepEqual(f.posts, ["/api/pix"]);
  assert.equal(flow.stage, "title");
});

test("/registerpix: 141 characters is re-asked without saving; 140 completes", async () => {
  const f = fixture();
  const flow = new AddPixToDB(f.bot);
  await flow.addPix(typed("/registerpix"));
  press(flow, "bank_Inter");
  assert.equal(await flow.handleResponse(typed("p".repeat(141))), false, "flow stays open");
  assert.deepEqual(f.posts, []);
  assert.match(f.sent.at(-1), /A chave PIX pode ter no máximo 140 caracteres/);
  assert.equal(await flow.handleResponse(typed("p".repeat(140))), true);
  assert.deepEqual(f.posts, ["/api/pix"]);
});

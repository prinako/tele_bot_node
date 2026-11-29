import { test, after } from "node:test";
import assert from "node:assert/strict";
import AgendaPayment from "../src/agendas/agenda_payment.js";

const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });

// Task 3 (docs/codebase-analysis-tasks.md): a new PIX key typed during /agenda
// must be saved before the flow continues; a failed save re-prompts instead of
// silently creating the bill with an unsaved (possibly someone else's) key.
// pixResponses: queued responses for POST /api/pix, consumed in order.
function fixture(pixResponses) {
  const pixPosts = [];
  const billPosts = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    if (path === "/api/pix" && init.method === "POST") {
      pixPosts.push(JSON.parse(init.body));
      const { status, data } = pixResponses.shift();
      return { ok: status < 400, status, json: async () => data };
    }
    if (path === "/api/agenda" && init.method === "POST") billPosts.push(JSON.parse(init.body));
    // GET /api/pix: the user has no saved key for this bank, so the flow asks for a new one.
    const data = path === "/api/pix" ? [] : { title: "T", amount: "1.00", date: "01/12/2026", description: "T", bank: "Inter", pix: "", chatId: -10, members: [] };
    return { ok: true, status: 200, json: async () => data };
  };
  const sent = [];
  const bot = {
    async sendMessage(_chatId, text) { sent.push(text); return { message_id: sent.length }; },
    async editMessageText() {},
    async editMessageReplyMarkup() {},
    async answerCallbackQuery() {},
  };
  const flow = new AgendaPayment(bot);
  flow.selectedChatId = -10;
  return { flow, sent, pixPosts, billPosts };
}

const typed = (text) => ({ chat: { id: -10 }, from: { id: 123 }, text });

async function reachNewPixStage(f) {
  await f.flow.handleKeyboard({ data: "bank_Inter", message: { chat: { id: -10 }, message_id: 1 }, from: { id: 123 } });
  assert.equal(f.flow.stage, "newPix");
}

test("a key already registered re-prompts and does not continue to the title", async () => {
  const f = fixture([{ status: 409, data: { error: "PIX could not be registered", code: "23505" } }]);
  await reachNewPixStage(f);
  await f.flow.handleResponse(typed("taken@x.com"));
  assert.equal(f.flow.stage, "newPix");
  assert.equal(f.flow.selectedPix, "");
  assert.match(f.sent.at(-1), /já está cadastrada/);
  assert.doesNotMatch(f.sent.join("\n"), /título da fatura/);
});

test("a backend failure re-prompts with a retry message", async () => {
  const f = fixture([{ status: 500, data: { error: "Internal server error" } }]);
  await reachNewPixStage(f);
  await f.flow.handleResponse(typed("new@x.com"));
  assert.equal(f.flow.stage, "newPix");
  assert.match(f.sent.at(-1), /Não consegui salvar a chave PIX/);
  assert.doesNotMatch(f.sent.join("\n"), /título da fatura/);
});

test("after a failure, a successfully saved key continues and is used on the bill", async () => {
  const f = fixture([
    { status: 409, data: { code: "23505" } },
    { status: 201, data: { id: "pix-1", pix: "mine_ok@x.com", bank: "Inter" } },
  ]);
  await reachNewPixStage(f);
  await f.flow.handleResponse(typed("taken@x.com"));
  await f.flow.handleResponse(typed("mine_ok@x.com"));
  assert.equal(f.flow.stage, "title");
  assert.equal(f.flow.selectedPix, "mine_ok@x.com");
  assert.equal(f.sent.at(-1), "Por favor, digite o título da fatura:");
  assert.deepEqual(f.pixPosts.map((p) => p.pix), ["taken@x.com", "mine_ok@x.com"]);

  await f.flow.sendFinalSummary(-10, undefined, 123, { id: 123 });
  assert.equal(f.billPosts[0].pix, "mine_ok@x.com");
});

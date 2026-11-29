import { test, after } from "node:test";
import assert from "node:assert/strict";
import AgendaPayment from "../src/agendas/agenda_payment.js";
import { belemTodayOrdinal, dueDateOrdinal } from "../src/utilities/calendar.js";

const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });

function fixture(isoNow) {
  const posts = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    let data = {};
    if (path === "/api/banks") data = [{ name: "Inter" }];
    if (path === "/api/agenda" && init.method === "POST") {
      posts.push(JSON.parse(init.body));
      data = { title: "Test", amount: "10.00", date: "", description: "Test", bank: "Inter", pix: "fake-key", chatId: -10, members: [] };
    }
    return { ok: true, json: async () => data };
  };
  const edits = [];
  const bot = {
    async sendMessage() { return { message_id: 1 }; },
    async editMessageText(text, options) { edits.push({ text, options }); },
    async editMessageReplyMarkup() {},
    async answerCallbackQuery() {},
  };
  const now = new Date(isoNow);
  const flow = new AgendaPayment(bot, { now: () => now });
  flow.selectedChatId = -10;
  flow.chat_id = -10;
  flow.message_id = 1;
  const days = () => edits.at(-1).options.reply_markup.inline_keyboard.flat().map((b) => Number(b.text));
  return { flow, posts, days, now };
}

async function createBill(isoNow, monthName, day) {
  const f = fixture(isoNow);
  await f.flow.handleKeyboard({ data: `month_${monthName}`, message: { chat: { id: -10 }, message_id: 1 }, from: { id: 123 } });
  await f.flow.handleKeyboard({ data: `day_${f.flow.selectedYear}_${f.flow.selectedMonth}_${day}`, message: { chat: { id: -10 }, message_id: 1 }, from: { id: 123 } });
  await f.flow.sendFinalSummary(-10, undefined, 123, { id: 123 });
  return f;
}

test("a January bill created in December is due next year and gets reminders", async () => {
  const f = await createBill("2026-12-20T12:00:00Z", "January", 10);
  assert.equal(f.posts[0].date, "10/01/2027");
  assert.ok(dueDateOrdinal(f.posts[0].date) - belemTodayOrdinal(f.now) > 0);
});

test("later months stay in the current year", async () => {
  const f = await createBill("2026-03-15T12:00:00Z", "June", 5);
  assert.equal(f.posts[0].date, "5/06/2026");
});

test("the current month offers only today and later days", async () => {
  const f = fixture("2026-11-29T12:00:00Z");
  await f.flow.handleKeyboard({ data: "month_November", message: { chat: { id: -10 }, message_id: 1 }, from: { id: 123 } });
  assert.equal(f.flow.selectedYear, 2026);
  assert.deepEqual(f.days(), [29, 30]);
});

test("the year boundary follows Belem time, not UTC", async () => {
  // 01:00 UTC on 1 Jan 2027 is still 22:00 on 31 Dec 2026 in Belem.
  const december = fixture("2027-01-01T01:00:00Z");
  await december.flow.handleKeyboard({ data: "month_December", message: { chat: { id: -10 }, message_id: 1 }, from: { id: 123 } });
  assert.equal(december.flow.selectedYear, 2026);
  assert.deepEqual(december.days(), [31]);

  const january = fixture("2027-01-01T01:00:00Z");
  await january.flow.handleKeyboard({ data: "month_January", message: { chat: { id: -10 }, message_id: 1 }, from: { id: 123 } });
  assert.equal(january.flow.selectedYear, 2027);
  assert.equal(january.days().length, 31);
});

test("February of next year uses that year's length (leap year)", async () => {
  const f = fixture("2027-12-10T12:00:00Z");
  await f.flow.handleKeyboard({ data: "month_February", message: { chat: { id: -10 }, message_id: 1 }, from: { id: 123 } });
  assert.equal(f.flow.selectedYear, 2028);
  assert.equal(f.days().length, 29);
});

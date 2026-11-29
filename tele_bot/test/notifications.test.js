import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, mentionHtml } from "../src/utilities/telegram_html.js";
import agendaFormatter from "../src/utilities/agenda_formatter.js";
import SchedulesEveryday from "../src/schedules/schedules_everyday.js";
import { memoryReminderHistory } from "../test-support/reminderHistory.js";

const bill = (extra = {}) => ({
  id: "bill-1", date: "04/11/2026", chatId: -10, title: "Test", amount: "10.00", description: "Test",
  bank: "Inter", pix: "fake-key", members: [], ...extra,
});

async function remind(isoNow, agenda) {
  const sent = [];
  const scheduler = new SchedulesEveryday({ async sendMessage(chat, text, options) { sent.push({ chat, text, options }); } }, {
    now: () => new Date(isoNow), loadAgendas: async () => [agenda], schedule: () => ({ destroy() {} }),
    ...memoryReminderHistory(),
  });
  await scheduler._checkIfNeedToNotify();
  return sent;
}

test("escapeHtml escapes &, < and > without double-escaping", () => {
  assert.equal(escapeHtml("a & <b> c"), "a &amp; &lt;b&gt; c");
  assert.equal(escapeHtml(null), "");
});

test("user-typed bill text cannot inject formatting into the HTML message", () => {
  const text = agendaFormatter(bill({
    title: "conta_luz & <b>", description: "*50%* <i>x</i>", pix: "joao_silva@x.com",
    members: [{ telegramId: 1, displayName: "Ana <script>", isResponsible: true, isPaid: false }],
  }));
  // Markdown markers are now plain text; HTML markup typed by users is escaped.
  assert.match(text, /<b>ATENÇÃO: FATURA CONTA_LUZ &amp; &lt;B&gt;<\/b>/);
  assert.match(text, /Descrição da fatura: \*50%\* &lt;i&gt;x&lt;\/i&gt;/);
  assert.match(text, /<code>joao_silva@x\.com<\/code>/);
  assert.match(text, /Ana &lt;script&gt;/);
  assert.doesNotMatch(text, /<script>|<i>/);
});

test("mentions prefer @username, fall back to a tg://user link, and never put user text in the link", () => {
  assert.equal(mentionHtml({ username: "bob_user", telegramId: 2 }), "@bob_user");
  assert.equal(mentionHtml({ telegramId: 3, firstName: "Carol & Co" }), '<a href="tg://user?id=3">Carol &amp; Co</a>');
  assert.equal(mentionHtml({ telegramId: "3\" onclick=\"x", displayName: "Eve" }), "Eve");
});

test("day 0 reminder tags only responsible members who have not paid", async () => {
  const sent = await remind("2026-11-04T12:00:00Z", bill({ members: [
    { telegramId: 1, displayName: "Paid Ana", isResponsible: true, isPaid: true },
    { telegramId: 2, username: "bob_user", isResponsible: true, isPaid: false },
    { telegramId: 3, firstName: "Carol", isResponsible: true, isPaid: false },
    { telegramId: 4, displayName: "Not Responsible", isResponsible: false, isPaid: false },
  ] }));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].options.parse_mode, "HTML");
  assert.match(sent[0].text, /Hoje é a data de vencimento\n\nAinda não pagaram: @bob_user, <a href="tg:\/\/user\?id=3">Carol<\/a>$/);
  assert.doesNotMatch(sent[0].text, /Ainda não pagaram:.*(Paid Ana|Not Responsible)/);
});

test("earlier reminders (days 3, 2, 1) do not tag anyone", async () => {
  // displayName is set so the existing member list shows "Bob" rather than
  // "@bob_user" (that list falls back to @username, which itself notifies).
  const sent = await remind("2026-11-03T12:00:00Z", bill({ members: [
    { telegramId: 2, username: "bob_user", displayName: "Bob", isResponsible: true, isPaid: false },
  ] }));
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Faltam 1 dia/);
  assert.doesNotMatch(sent[0].text, /Ainda não pagaram|@bob_user|tg:\/\/user/);
});

test("day 0 with everyone paid or no member records adds no tag line", async () => {
  const allPaid = await remind("2026-11-04T12:00:00Z", bill({ members: [
    { telegramId: 2, username: "bob_user", isResponsible: true, isPaid: true },
  ] }));
  const noMembers = await remind("2026-11-04T12:00:00Z", bill());
  for (const sent of [allPaid, noMembers]) {
    assert.equal(sent.length, 1);
    assert.doesNotMatch(sent[0].text, /Ainda não pagaram/);
  }
});

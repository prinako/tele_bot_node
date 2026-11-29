import { test } from "node:test";
import assert from "node:assert/strict";
import AgendaPayment from "../src/agendas/agenda_payment.js";
import agendaFormatter from "../src/utilities/agenda_formatter.js";
import getMemberName from "../src/utilities/get_member_name.js";

// Task 13 (docs/codebase-analysis-tasks.md): user-facing text is Portuguese;
// internal callback data is unchanged.
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

test("month buttons show Portuguese names in rows of three; callback data is unchanged", () => {
  const keyboard = new AgendaPayment({}).generateMonthKeyboard();
  assert.deepEqual(keyboard.map((row) => row.length), [3, 3, 3, 3]);
  const buttons = keyboard.flat();
  assert.deepEqual(buttons.map((b) => b.text), MONTHS);
  assert.equal(buttons[0].callback_data, "month_January");
  assert.equal(buttons[2].callback_data, "month_March");
  assert.equal(buttons[11].callback_data, "month_December");
});

test("pressing a month answers in Portuguese and selects that month", async () => {
  const edits = [];
  const flow = new AgendaPayment(
    { async editMessageText(text) { edits.push(text); } },
    { now: () => new Date("2026-02-10T12:00:00Z") },
  );
  // Press the button labelled "Março", sending whatever data it carries.
  const marco = flow.generateMonthKeyboard().flat().find((b) => b.text === "Março");
  await flow.handleKeyboard({ data: marco.callback_data, message: { chat: { id: -10 }, message_id: 1 }, from: { id: 1 } });
  assert.equal(flow.selectedMonth, "03");
  assert.equal(edits.at(-1), "Você selecionou Março de 2026. Agora selecione o dia:");
});

test("bill heading and nameless-member fallback are Portuguese", () => {
  const text = agendaFormatter({ title: "Luz", amount: "10.00", date: "01/12/2099", description: "T", bank: "Inter", pix: "k", members: [] });
  assert.match(text, /^⚠️⚠️ <b>ATENÇÃO: FATURA LUZ<\/b> ⚠️⚠️\n/);
  assert.doesNotMatch(text, /ATTENTION|BILL/);
  assert.equal(getMemberName({}), "Desconhecido");
});

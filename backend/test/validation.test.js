import { after, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Task 11 (docs/codebase-analysis-tasks.md): agreed limits are title 100,
// description 500, PIX 140 characters; due dates must be real days, not before
// today in America/Belem. Rejected input never reaches the database.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/db/postgres.js")) {
      const source = `const fail = () => { throw new Error("database must not be reached"); };
        export const query = fail; export const getClient = fail; export const closeDB = async () => {};`;
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { validateAgendaInput, validatePixInput, LIMITS } = await import("../src/utils/validation.js");
const agenda = await import("../src/controllers/agenda.controller.js");
const pix = await import("../src/controllers/pix.controller.js");
hooks.deregister();
after(() => {});

// 2026-11-29 12:00 in Belem (UTC-3).
const now = new Date("2026-11-29T15:00:00Z");
const valid = { title: "Luz", description: "R$ 5.00 por cada pessoa", pix: "joao_silva@x.com", date: "29/11/2026" };
const create = (patch) => validateAgendaInput({ ...valid, ...patch }, { creating: true, now });
const rejects = (fn, message) => assert.throws(fn, (error) => error.status === 400 && error.code === "INVALID_INPUT" && message.test(error.message));

test("limits match the agreed values", () => {
  assert.deepEqual(LIMITS, { title: 100, description: 500, pix: 140 });
});

test("fields at the limit pass; one character over is rejected with the field and limit", () => {
  create({ title: "t".repeat(100), description: "d".repeat(500), pix: "p".repeat(140) });
  rejects(() => create({ title: "t".repeat(101) }), /^title must be at most 100 characters$/);
  rejects(() => create({ description: "d".repeat(501) }), /^description must be at most 500 characters$/);
  rejects(() => create({ pix: "p".repeat(141) }), /^pix must be at most 140 characters$/);
});

test("length counts characters people see (emoji and accents count once)", () => {
  create({ title: "💡".repeat(100) }); // 200 UTF-16 units, 100 characters
  create({ title: "ã".repeat(100) });
  rejects(() => create({ title: "💡".repeat(101) }), /at most 100/);
});

test("creation requires title, PIX key and date; values must be non-empty text", () => {
  for (const field of ["title", "pix", "date"]) {
    rejects(() => create({ [field]: undefined }), new RegExp(`^${field} is required$`));
  }
  rejects(() => create({ title: "   " }), /^title must not be empty$/);
  rejects(() => create({ pix: 123 }), /^pix must be text$/);
  rejects(() => create({ title: null }), /^title must be text$/);
  create({ description: "" }); // an empty description is allowed
  create({ description: undefined });
});

test("due date: today and later pass; past days, impossible days and bad formats are rejected", () => {
  for (const date of ["29/11/2026", "1/12/2026", "2026-12-31", "29/02/2028", "01/01/2027"]) create({ date });
  rejects(() => create({ date: "28/11/2026" }), /^date must not be before today$/);
  rejects(() => create({ date: "2025-12-31" }), /before today/);
  for (const date of ["31/02/2027", "29/02/2027", "2026-13-01", "tomorrow", "29-11-2026", "", 20261129]) {
    rejects(() => create({ date }), /^date must be a real date/);
  }
});

test("today is Belem's date, not UTC's", () => {
  // 01:00 UTC on 30 Nov is still 22:00 on 29 Nov in Belem: the 29th is today.
  const lateEvening = new Date("2026-11-30T01:00:00Z");
  validateAgendaInput({ ...valid, date: "29/11/2026" }, { creating: true, now: lateEvening });
  // 02:00 Belem on 30 Nov: the 29th is now in the past.
  const nextMorning = new Date("2026-11-30T05:00:00Z");
  rejects(() => validateAgendaInput({ ...valid, date: "29/11/2026" }, { creating: true, now: nextMorning }), /before today/);
});

test("edits check only the fields sent, so an overdue bill's other fields stay editable", () => {
  const edit = (data) => validateAgendaInput(data, { creating: false, now });
  edit({}); // e.g. payment-only updates
  edit({ isPaid: true, telegramId: 123 });
  edit({ title: "Renamed" }); // the stored date may be in the past; it is not sent
  rejects(() => edit({ date: "01/01/2026" }), /before today/);
  rejects(() => edit({ title: "t".repeat(101) }), /at most 100/);
});

test("standalone PIX keys use the same 140-character limit", () => {
  validatePixInput({ pix: "p".repeat(140) }, { creating: true });
  rejects(() => validatePixInput({ pix: "p".repeat(141) }, { creating: true }), /at most 140/);
  rejects(() => validatePixInput({}, { creating: true }), /pix is required/);
  validatePixInput({ bank: "Inter" }, { creating: false }); // bank-only update
});

async function invoke(handler, req) {
  const result = {};
  const res = { status(c) { result.status = c; return this; }, json(b) { result.status ??= 200; result.body = b; return this; } };
  await handler({ params: { id: "00000000-0000-0000-0000-000000000001" }, query: {}, body: {}, ...req }, res, (error) => { result.next = error; });
  return result;
}

test("controllers answer 400 with the reason and never reach the database", async () => {
  const cases = [
    [agenda.create, { body: { ...valid, title: "t".repeat(101), senderId: 1, amount: "10.00" } }, "title must be at most 100 characters"],
    [agenda.create, { body: { ...valid, date: "01/01/2020", senderId: 1, amount: "10.00" } }, "date must not be before today"],
    [agenda.patch, { body: { description: "d".repeat(501) } }, "description must be at most 500 characters"],
    [pix.create, { body: { pix: "p".repeat(141), bank: "Inter" } }, "pix must be at most 140 characters"],
    [pix.patch, { body: { pix: "" } }, "pix must not be empty"],
  ];
  for (const [handler, req, message] of cases) {
    const result = await invoke(handler, req);
    assert.equal(result.next, undefined, `${message}: must not reach the error handler/database`);
    assert.deepEqual([result.status, result.body], [400, { error: message }]);
  }
});

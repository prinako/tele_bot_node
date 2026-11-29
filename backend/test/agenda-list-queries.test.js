import { after, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Task 9 (docs/codebase-analysis-tasks.md): bill lists must load their details
// in one batched query, not one query per bill (N+1). The database boundary is
// replaced; this file never opens a pool. Output equivalence against real
// PostgreSQL is covered in test/integration/payments.test.js.
const db = { calls: [], ids: [] };
globalThis.__agendaListDatabase = db;
const databaseModule = `
  const state = globalThis.__agendaListDatabase;
  const detail = (id) => ({ id, created_by_user_id: "u", created_by_telegram_id: "1", chat_id: "-10",
    total_amount: "10.00", title: "Bill " + id, due_date_text: "01/12/2026", members: [] });
  export const query = async (sql, args = []) => {
    state.calls.push(sql);
    if (sql.includes("json_agg")) {
      // Old shape: one id per call ($1). New shape: an array of ids (ANY($1)).
      const ids = Array.isArray(args[0]) ? args[0] : [args[0]];
      // Return rows in a different order than requested, as SQL may.
      return { rows: [...ids].reverse().map(detail) };
    }
    return { rows: state.ids.map((id) => ({ id, created_at: "2026-01-01" })) };
  };
  export const getClient = async () => { throw new Error("no transactions in list reads"); };
  export const closeDB = async () => {};
`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/db/postgres.js")) {
      return { url: `data:text/javascript,${encodeURIComponent(databaseModule)}`, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const repo = await import("../src/repositories/agenda.repository.js");
hooks.deregister();
after(() => { delete globalThis.__agendaListDatabase; });

const lists = [
  ["admin list", () => repo.getAllAgendaPaymentsForAdmin()],
  ["pending list (scheduler)", () => repo.getAllAgendaPayment((rows) => rows)],
  ["user list (bot)", () => repo.getAllAgendaPaymentBySender(1)],
];

for (const [name, load] of lists) {
  test(`${name}: two queries for five bills, in the listed order`, async () => {
    db.ids = ["b1", "b2", "b3", "b4", "b5"];
    db.calls = [];
    const bills = await load();
    assert.equal(db.calls.length, 2, `expected ids + one batched detail query, got ${db.calls.length}`);
    assert.deepEqual(bills.map((b) => b.id), db.ids, "order follows the id query, not the detail query");
  });

  test(`${name}: an empty list runs only the id query`, async () => {
    db.ids = [];
    db.calls = [];
    assert.deepEqual(await load(), []);
    assert.equal(db.calls.length, 1);
  });
}

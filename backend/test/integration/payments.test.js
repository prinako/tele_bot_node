import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const enabled = process.env.TELEBOT_DISPOSABLE_DATABASE === "1";
let db;
let agenda;
if (enabled) {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/telebot_disposable_test");
  process.env.DATABASE_URL = url.href;
  db = await import("../../src/db/postgres.js");
  agenda = await import("../../src/repositories/agenda.repository.js");
}
before(async () => {
  if (!enabled) return;
  await db.query(await readFile(new URL("../../src/db/schema.sql", import.meta.url), "utf8"));
  await db.query("INSERT INTO users (telegram_id) VALUES (111), (222), (333)");
  const installation = await db.query("INSERT INTO bot_installations (telegram_chat_id, chat_type) VALUES (-10, 'supergroup') RETURNING id");
  await db.query(`INSERT INTO bot_installation_users (bot_installation_id,user_id,telegram_chat_id,telegram_user_id)
    SELECT $1,id,-10,telegram_id FROM users`, [installation.rows[0].id]);
});
after(async () => { if (enabled) await db.closeDB(); });

async function createBill(amount = "10.00", members = [111, 222]) {
  return agenda.insetAgendaPayment({ senderId: 111, chatId: -10, amount, members,
    title: "Disposable bill", description: "Test", date: "01/12/2026", pix: "test-key", bank: "Inter" }, value => value);
}
function shares(bill) { return bill.members.filter(m => m.isResponsible).map(m => Number(m.amountShare).toFixed(2)).sort(); }
const options = { skip: !enabled };

test("amount-only and combined edits recalculate from the new total", options, async () => {
  const bill = await createBill();
  const edited = await agenda.updateAgendaPayment(bill.id, { amount: "20.00" });
  assert.deepEqual(shares(edited), ["10.00", "10.00"]);
  const combined = await agenda.updateAgendaPayment(bill.id, { amount: "10.00", members: [111,222,333] });
  assert.deepEqual(shares(combined), ["3.34", "3.34", "3.34"]);
  const changedMembers = await agenda.updateAgendaPayment(bill.id, { members: [111,333] });
  assert.deepEqual(shares(changedMembers), ["5.00", "5.00"]);
});

test("paid shares block edits, including attempts to unpay and edit in one request", options, async () => {
  const bill = await createBill();
  await agenda.updateAgendaPayment(bill.id, { isPaid: true, telegramId: 111 });
  await assert.rejects(agenda.updateAgendaPayment(bill.id, { amount: "12.00" }), {status:409});
  await assert.rejects(agenda.updateAgendaPayment(bill.id, { members: [111] }), {status:409});
  await assert.rejects(agenda.updateAgendaPayment(bill.id, { amount: "12.00", isPaid:false }), {status:409});
  await agenda.updateAgendaPayment(bill.id, { isPaid:false, telegramId:111 });
  assert.deepEqual(shares(await agenda.updateAgendaPayment(bill.id, { amount:"12.00" })), ["6.00", "6.00"]);
});

test("invalid edits roll back the amount and membership together", options, async () => {
  const bill = await createBill();
  await assert.rejects(agenda.updateAgendaPayment(bill.id, { amount:"12.001", members:[111,333] }), {status:400});
  const original = await agenda.getAgendaPaymentById(bill.id);
  assert.equal(original.amount, "10.00");
  assert.deepEqual(original.members.filter(m => m.isResponsible).map(m => m.telegramId).sort(), [111,222]);
  await assert.rejects(agenda.updateAgendaPayment(bill.id, {members:[]}), {status:400});
  // Task 6: a NOT NULL violation is a 400 client error (previously false -> 404).
  await assert.rejects(agenda.updateAgendaPayment(bill.id, {amount:"12.00",members:[111,333],title:null}), {status:400, code:"23502"});
  const rolledBack = await agenda.getAgendaPaymentById(bill.id);
  assert.equal(rolledBack.amount,"10.00");
  assert.deepEqual(rolledBack.members.filter(m=>m.isResponsible).map(m=>m.telegramId).sort(),[111,222]);
});

test("concurrent confirmations leave the bill fully paid", options, async () => {
  const bill = await createBill();
  await Promise.all([111,222].map(telegramId => agenda.updateAgendaPayment(bill.id, {isPaid:true,telegramId})));
  assert.equal((await agenda.getAgendaPaymentById(bill.id)).isFullyPaid, true);
});

test("an edit waits for an in-flight paid update and then rejects", options, async () => {
  const bill = await createBill();
  const blocker = await db.getClient();
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM agenda_payments WHERE id=$1 FOR UPDATE", [bill.id]);
    await blocker.query(`UPDATE agenda_payment_members SET is_paid=TRUE WHERE agenda_payment_id=$1`, [bill.id]);
    const pending = agenda.updateAgendaPayment(bill.id, {amount:"20.00"});
    // Attach a rejection handler immediately; the transaction deliberately blocks it.
    const check = assert.rejects(pending, {status:409});
    await blocker.query("COMMIT");
    await check;
    assert.equal((await agenda.getAgendaPaymentById(bill.id)).amount, "10.00");
  } finally { await blocker.query("ROLLBACK"); blocker.release(); }
});

test("creation uses equal upward-rounded shares and exposes the surplus", options, async () => {
  const bill = await createBill("10.00", [111,222,333]);
  assert.deepEqual(shares(bill), ["3.34", "3.34", "3.34"]);
  assert.equal(bill.amount, "10.00");
  assert.equal(bill.allocatedAmount, "10.02");
  assert.equal(bill.surplusAmount, "0.02");
  const tiny = await createBill("0.01", [111,222,333]);
  assert.deepEqual(shares(tiny), ["0.01", "0.01", "0.01"]);
  assert.equal(tiny.surplusAmount, "0.02");
});

test("creation rejects excess precision and makes no partial bill", options, async () => {
  const before = await db.query("SELECT count(*) FROM agenda_payments");
  const invalid = await createBill("10.001", [111,222,333]);
  assert.equal(invalid.status, 400);
  const after = await db.query("SELECT count(*) FROM agenda_payments");
  assert.equal(after.rows[0].count, before.rows[0].count);
});

test("schema initialization seeds missing banks and repeated startup preserves administrator settings", options, async () => {
  const schema = await readFile(new URL("../../src/db/schema.sql", import.meta.url), "utf8");
  const fresh = await db.query("SELECT sort_order, is_active FROM banks WHERE name='Nubank'");
  assert.equal(fresh.rows[0].sort_order,50);
  assert.equal(fresh.rows[0].is_active,true);
  await db.query("UPDATE banks SET sort_order=987, is_active=FALSE, updated_at='2026-01-01T00:00:00Z' WHERE name='Inter'");
  await db.query("INSERT INTO banks (name,sort_order) VALUES ('Disposable custom bank', 12)");
  const before = await db.query("SELECT * FROM banks WHERE name IN ('Inter','Disposable custom bank') ORDER BY name");
  // Exercise the same whole-schema transaction used by backend startup.
  const client = await db.getClient();
  try {
    await client.query("BEGIN"); await client.query(schema); await client.query("COMMIT");
  } finally { client.release(); }
  const after = await db.query("SELECT * FROM banks WHERE name IN ('Inter','Disposable custom bank') ORDER BY name");
  assert.deepEqual(after.rows,before.rows);
  const names = await db.query("SELECT name FROM banks");
  assert.equal(new Set(names.rows.map(row=>row.name)).size,names.rowCount);
});


test("controller reports paid-edit conflicts and invalid precision without hiding the reason", options, async () => {
  const { patch } = await import("../../src/controllers/agenda.controller.js");
  const bill = await createBill();
  await agenda.updateAgendaPayment(bill.id,{isPaid:true,telegramId:111});
  const response = {status(code) {this.code=code;return this;},json(body) {this.body=body;return this;}};
  const next = error => assert.fail(`Unexpected error middleware: ${error.code}`);
  await patch({params:{id:bill.id},body:{amount:"20.00"},query:{}},response,next);
  assert.equal(response.code,409);
  assert.match(response.body.error,/unpaid/);
  await agenda.updateAgendaPayment(bill.id,{isPaid:false,telegramId:111});
  await patch({params:{id:bill.id},body:{amount:"20.001"},query:{}},response,next);
  assert.equal(response.code,400);
  assert.match(response.body.error,/two decimal places/);
});

// Task 4 (docs/codebase-analysis-tasks.md): bulk member payment states are all-or-nothing.
test("bulk payments update several members in one transaction and mark the bill fully paid", options, async () => {
  const bill = await createBill();
  const updated = await agenda.setAgendaMemberPayments(bill.id, [{telegramId:222,isPaid:true},{telegramId:111,isPaid:true}]);
  assert.deepEqual(updated.members.filter(m=>m.isResponsible).map(m=>m.isPaid),[true,true]);
  assert.equal(updated.isFullyPaid,true);
  const unpaid = await agenda.setAgendaMemberPayments(bill.id, [{telegramId:111,isPaid:false}]);
  assert.equal(unpaid.isFullyPaid,false);
});

test("bulk payments roll back every member when one target is not responsible", options, async () => {
  const bill = await createBill(); // responsible: 111, 222 (333 is in the group but not on the bill)
  await assert.rejects(
    agenda.setAgendaMemberPayments(bill.id, [{telegramId:111,isPaid:true},{telegramId:333,isPaid:true}]),
    {status:400, code:"NOT_RESPONSIBLE"},
  );
  const after = await agenda.getAgendaPaymentById(bill.id);
  assert.deepEqual(after.members.filter(m=>m.isResponsible).map(m=>m.isPaid),[false,false], "111 must not be saved alone");
  assert.equal(after.isFullyPaid,false);
});

test("bulk payments keep the original paid_at for members who were already paid", options, async () => {
  const bill = await createBill();
  await agenda.setAgendaMemberPayments(bill.id, [{telegramId:111,isPaid:true}]);
  await db.query(`UPDATE agenda_payment_members SET paid_at='2026-01-02T03:04:05Z'
    WHERE agenda_payment_id=$1 AND user_id=(SELECT id FROM users WHERE telegram_id=111)`, [bill.id]);
  await agenda.setAgendaMemberPayments(bill.id, [{telegramId:111,isPaid:true},{telegramId:222,isPaid:true}]);
  const row = await db.query(`SELECT paid_at FROM agenda_payment_members
    WHERE agenda_payment_id=$1 AND user_id=(SELECT id FROM users WHERE telegram_id=111)`, [bill.id]);
  assert.equal(row.rows[0].paid_at.toISOString(),"2026-01-02T03:04:05.000Z");
});

test("bulk payments wait for an in-flight edit lock on the bill", options, async () => {
  const bill = await createBill();
  const blocker = await db.getClient();
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM agenda_payments WHERE id=$1 FOR UPDATE", [bill.id]);
    let settled = false;
    const pending = agenda.setAgendaMemberPayments(bill.id, [{telegramId:111,isPaid:true}]).finally(()=>{settled=true;});
    await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(settled,false,"the batch must wait for the bill lock");
    await blocker.query("COMMIT");
    assert.equal((await pending).members.find(m=>m.telegramId===111).isPaid,true);
  } finally { await blocker.query("ROLLBACK").catch(()=>{}); blocker.release(); }
});

test("bulk payment controller returns 400 with the reason, and 404 for a missing bill", options, async () => {
  const { updatePayments } = await import("../../src/controllers/paymentMembers.controller.js");
  const bill = await createBill();
  const response = () => ({status(code) {this.code=code;return this;},json(body) {this.body=body;return this;}});
  const next = error => assert.fail(`Unexpected error middleware: ${error.code}`);
  for (const payments of [[], [{telegramId:111,isPaid:"true"}], [{telegramId:111,isPaid:true},{telegramId:111,isPaid:false}], [{telegramId:333,isPaid:true}]]) {
    const res = response();
    await updatePayments({params:{id:bill.id},body:{payments}},res,next);
    assert.equal(res.code,400,JSON.stringify(payments));
    assert.ok(res.body.error);
  }
  const missing = response();
  await updatePayments({params:{id:"00000000-0000-0000-0000-000000000000"},body:{payments:[{telegramId:111,isPaid:true}]}},missing,next);
  assert.equal(missing.code,404);
});

// Task 9: batched list reads must return exactly what the old per-bill reads did.
test("list endpoints match per-bill reads (same bills, fields, members and order)", options, async () => {
  const bills = [await createBill("10.00",[111,222]), await createBill("9.99",[111,222,333]), await createBill("5.00",[222])];
  await agenda.setAgendaMemberPayments(bills[0].id, [{telegramId:111,isPaid:true}]);
  await agenda.setAgendaMemberPayments(bills[2].id, [{telegramId:222,isPaid:true}]); // fully paid -> not pending
  const perBill = async (list) => Promise.all(list.map((bill) => agenda.getAgendaPaymentById(bill.id)));
  const lists = {
    admin: await agenda.getAllAgendaPaymentsForAdmin(),
    pending: await agenda.getAllAgendaPayment((rows) => rows),
    byUser222: await agenda.getAllAgendaPaymentBySender(222),
    byUser333: await agenda.getAllAgendaPaymentBySender(333),
  };
  for (const [name, list] of Object.entries(lists)) {
    assert.ok(list.length > 0, name);
    assert.deepEqual(list, await perBill(list), `${name}: batched rows differ from single-bill reads`);
  }
  const ids = (list) => list.map((bill) => bill.id);
  const [a, b, c] = ids(bills);
  // Orders and filters are unchanged: admin newest first; others oldest first.
  assert.deepEqual(ids(lists.admin).filter((id) => [a, b, c].includes(id)), [c, b, a]);
  assert.deepEqual(ids(lists.pending).filter((id) => [a, b, c].includes(id)), [a, b]);
  assert.deepEqual(ids(lists.byUser222).filter((id) => [a, b, c].includes(id)), [a, b]);
  assert.deepEqual(ids(lists.byUser333).filter((id) => [a, b, c].includes(id)), [b]);
});

// Task 11: validation runs before the database; overdue bills stay editable.
test("validated creation rejects invalid input with no rows, and overdue bills stay editable", options, async () => {
  const service = await import("../../src/services/agenda.service.js");
  const before = await db.query("SELECT count(*) FROM agenda_payments");
  const input = { senderId: 111, chatId: -10, amount: "10.00", members: [111], title: "Disposable bill",
    description: "Test", pix: "test-key", bank: "Inter", date: "01/12/2099" };
  for (const bad of [{ date: "01/01/2020" }, { title: "t".repeat(101) }, { pix: "p".repeat(141) }, { date: "31/02/2099" }]) {
    await assert.rejects(service.createAgendaPayment({ ...input, ...bad }), { status: 400, code: "INVALID_INPUT" });
  }
  assert.equal((await db.query("SELECT count(*) FROM agenda_payments")).rows[0].count, before.rows[0].count);
  assert.ok((await service.createAgendaPayment(input)).id, "valid input is created");

  // A bill stored before these rules, already overdue (inserted below the service).
  const overdue = await agenda.insetAgendaPayment({ ...input, date: "01/01/2020" }, (value) => value);
  const renamed = await service.updateAgenda(overdue.id, { title: "Renamed overdue bill" });
  assert.equal(renamed.title, "Renamed overdue bill");
  assert.equal(renamed.date, "01/01/2020", "its stored date is untouched");
  await assert.rejects(service.updateAgenda(overdue.id, { date: "02/01/2020" }), { status: 400, code: "INVALID_INPUT" });
});

// Task 14: reminder history. Never duplicate; history is deleted with its bill.
test("reminder claims: once per bill and day, releasable, atomic under concurrency", options, async () => {
  const reminders = await import("../../src/repositories/reminders.repository.js");
  const bill = await createBill();
  assert.equal(await reminders.claimReminder(bill.id, "2026-11-29", 2), true, "first claim wins");
  assert.equal(await reminders.claimReminder(bill.id, "2026-11-29", 2), false, "a rerun on the same day does not");
  assert.equal(await reminders.claimReminder(bill.id, "2026-11-30", 1), true, "the next day is a new reminder");
  await reminders.releaseReminder(bill.id, "2026-11-29");
  assert.equal(await reminders.claimReminder(bill.id, "2026-11-29", 2), true, "a released claim can be retried");
  await reminders.releaseReminder(bill.id, "2026-12-25"); // releasing nothing is fine

  const other = await createBill();
  const results = await Promise.all(Array.from({ length: 8 }, () => reminders.claimReminder(other.id, "2026-11-29", 0)));
  assert.equal(results.filter(Boolean).length, 1, "exactly one concurrent claim wins");
});

test("reminder history is deleted with its bill and survives a schema re-apply", options, async () => {
  const reminders = await import("../../src/repositories/reminders.repository.js");
  const bill = await createBill();
  await reminders.claimReminder(bill.id, "2026-11-29", 0);
  const client = await db.getClient();
  try { // the same whole-schema transaction backend startup runs
    await client.query("BEGIN"); await client.query(await readFile(new URL("../../src/db/schema.sql", import.meta.url), "utf8")); await client.query("COMMIT");
  } finally { client.release(); }
  const kept = await db.query("SELECT days_left FROM agenda_reminder_deliveries WHERE agenda_payment_id=$1", [bill.id]);
  assert.deepEqual(kept.rows, [{ days_left: 0 }], "existing history is untouched by startup");
  await agenda.deleteAgendaPayment(bill.id);
  const gone = await db.query("SELECT 1 FROM agenda_reminder_deliveries WHERE agenda_payment_id=$1", [bill.id]);
  assert.equal(gone.rowCount, 0);
  assert.equal(await reminders.claimReminder(bill.id, "2026-11-30", 0), null, "a deleted bill cannot be claimed");
});

test("reminder controller: 201/200 for claims, 404 for a missing bill, 400 for bad input, 204 for release", options, async () => {
  const { claim, release } = await import("../../src/controllers/reminders.controller.js");
  const bill = await createBill();
  const call = async (handler, req) => {
    const out = {};
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, end() { return this; } };
    await handler({ params: {}, body: {}, ...req }, res, (error) => assert.fail(`unexpected error ${error?.code}`));
    return out;
  };
  assert.deepEqual(await call(claim, { params: { id: bill.id }, body: { reminderDate: "2026-11-29", daysLeft: 3 } }), { status: 201, body: { claimed: true } });
  assert.deepEqual(await call(claim, { params: { id: bill.id }, body: { reminderDate: "2026-11-29", daysLeft: 3 } }), { status: 200, body: { claimed: false } });
  assert.equal((await call(claim, { params: { id: "00000000-0000-0000-0000-000000000000" }, body: { reminderDate: "2026-11-29", daysLeft: 0 } })).status, 404);
  for (const body of [{ reminderDate: "29/11/2026", daysLeft: 0 }, { reminderDate: "2026-02-30", daysLeft: 0 }, { reminderDate: "2026-11-29", daysLeft: 4 }, { reminderDate: "2026-11-29", daysLeft: "1" }, {}]) {
    assert.equal((await call(claim, { params: { id: bill.id }, body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call(release, { params: { id: bill.id, reminderDate: "2026-11-29" } })).status, 204);
  assert.equal((await call(release, { params: { id: bill.id, reminderDate: "nope" } })).status, 400);
});

// Task 14 upgrade path: an existing database (all tables except the new one,
// with data) gets the table from the normal startup schema, data untouched.
test("upgrading an existing database adds reminder history without touching existing data", options, async () => {
  const bill = await createBill();
  await db.query("DROP TABLE agenda_reminder_deliveries"); // the pre-upgrade state
  const before = await db.query("SELECT * FROM agenda_payments ORDER BY id");
  const client = await db.getClient();
  try {
    await client.query("BEGIN"); await client.query(await readFile(new URL("../../src/db/schema.sql", import.meta.url), "utf8")); await client.query("COMMIT");
  } finally { client.release(); }
  assert.deepEqual((await db.query("SELECT * FROM agenda_payments ORDER BY id")).rows, before.rows);
  const reminders = await import("../../src/repositories/reminders.repository.js");
  assert.equal(await reminders.claimReminder(bill.id, "2026-11-29", 0), true, "the new table works after upgrade");
});

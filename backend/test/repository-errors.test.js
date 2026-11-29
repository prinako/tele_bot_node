import { after, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Task 6 (docs/codebase-analysis-tasks.md): database failures must reach the
// Express error handler (sanitized 500), not be reported as "not found",
// "could not be created" or an empty/false result. Errors caused by the
// request's own data keep a 4xx status.
//
// The database boundary is replaced before the real repositories load; this
// file never opens a pool or reads a database URL.
const db = { failure: null };
globalThis.__repositoryErrorsDatabase = db;
const databaseModule = `
  const state = globalThis.__repositoryErrorsDatabase;
  const run = async (sql) => {
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [], rowCount: 0 };
    throw state.failure;
  };
  export const query = run;
  export const getClient = async () => ({ query: run, release() {} });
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
const agenda = await import("../src/controllers/agenda.controller.js");
const pix = await import("../src/controllers/pix.controller.js");
const members = await import("../src/controllers/paymentMembers.controller.js");
const { createApp } = await import("../src/app.js");
hooks.deregister();
after(() => { delete globalThis.__repositoryErrorsDatabase; });

const outage = () => Object.assign(new Error("Disposable connection lost"), { code: "57P01" });
const pgError = (code) => Object.assign(new Error(`Disposable SQLSTATE ${code}`), { code });

// Calls a controller and reports whether it answered itself or called next(error).
async function invoke(handler, req) {
  const result = {};
  const res = {
    status(code) { result.status = code; return this; },
    json(body) { result.status ??= 200; result.body = body; return this; },
  };
  await handler({ params: {}, query: {}, body: {}, ...req }, res, (error) => { result.next = error; });
  return result;
}

const id = "00000000-0000-0000-0000-000000000001";
const endpoints = [
  ["GET /api/agenda", agenda.list, {}],
  ["GET /api/agenda/user/:telegramId", agenda.listByUser, { params: { telegramId: "123" } }],
  ["GET /api/agenda/:id", agenda.getById, { params: { id } }],
  ["PATCH /api/agenda/:id", agenda.patch, { params: { id }, body: { title: "x" } }],
  ["DELETE /api/agenda/:id", agenda.remove, { params: { id } }],
  ["POST /api/agenda", agenda.create, { body: { senderId: 123, amount: "10.00", title: "x", pix: "k", date: "01/12/2099" } }],
  ["GET /api/agenda/:id/members", members.list, { params: { id } }],
  ["POST /api/pix", pix.create, { body: { pix: "k", bank: "Inter", telegramId: 123 } }],
  ["GET /api/pix", pix.list, { query: { senderId: "123", bank: "Inter" } }],
  ["PATCH /api/pix/:id", pix.patch, { params: { id }, body: { pix: "k" } }],
];

for (const [name, handler, req] of endpoints) {
  test(`${name}: a database outage reaches the error handler`, { timeout: 2000 }, async () => {
    db.failure = outage();
    const result = await invoke(handler, req);
    assert.equal(result.next, db.failure, `expected next(error), got status ${result.status} ${JSON.stringify(result.body)}`);
  });
}

test("real app: the scheduler's pending-bill read returns 500, not 200 false, during an outage", async (t) => {
  db.failure = outage();
  const config = { nodeEnv: "development", botApiToken: "test-service-token-".repeat(3), adminPasswordHash: `${"ab".repeat(16)}:${"cd".repeat(64)}`, corsOrigins: ["http://localhost:3001"], cookieSecure: false };
  const app = createApp({ config, dbQuery: async () => { throw new Error("authorization must not query"); } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/agenda`, {
    headers: { Authorization: `Bearer ${config.botApiToken}` },
  });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Internal server error" });
});

// Errors caused by the request's data stay client errors (4xx), with the
// existing generic or specific message, not 500.
test("bad request data: not-null, invalid id and invalid value map to 400", async () => {
  for (const code of ["23502", "22P02", "22007"]) {
    db.failure = pgError(code);
    // Input passes task 11 validation; the (fake) database raises the error.
    const result = await invoke(agenda.patch, { params: { id }, body: { title: "x" } });
    assert.equal(result.next?.status, 400, `SQLSTATE ${code}`);
  }
});

test("duplicate PIX keeps 409 on create and now also on update", async () => {
  db.failure = pgError("23505");
  const created = await invoke(pix.create, { body: { pix: "k", bank: "Inter", telegramId: 123 } });
  assert.equal(created.status, 409);
  assert.equal(created.body.code, "23505", "the bot recognizes duplicates by this code");
  const updated = await invoke(pix.patch, { params: { id }, body: { pix: "k" } });
  assert.equal(updated.status, 409);
});

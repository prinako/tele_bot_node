import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import { installShutdown } from "../src/shutdown.js";

// Task 5 (docs/codebase-analysis-tasks.md): with Node as PID 1 the backend must
// handle SIGTERM itself: drain HTTP, then close the database pool, then exit.

async function listen(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

function harness(server, overrides = {}) {
  const signals = new EventEmitter();
  const events = [];
  const stop = installShutdown(server, {
    signals,
    closeDB: async () => { events.push("closeDB"); },
    onStopped: (error) => events.push(error ? `stopped:${error.message}` : "stopped"),
    ...overrides,
  });
  return { signals, events, stop };
}

for (const signal of ["SIGTERM", "SIGINT"]) {
  test(`${signal} closes HTTP, then the pool, and removes its listeners`, async () => {
    const { server } = await listen((_req, res) => res.end("ok"));
    const h = harness(server);
    h.signals.emit(signal);
    await h.stop();
    assert.equal(server.listening, false);
    assert.deepEqual(h.events, ["closeDB", "stopped"]);
    assert.equal(h.signals.listenerCount("SIGTERM"), 0);
    assert.equal(h.signals.listenerCount("SIGINT"), 0);
  });
}

test("an in-flight request completes before the pool is closed", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const events = [];
  const { server, url } = await listen(async (_req, res) => { await gate; events.push("response"); res.end("done"); });
  const h = harness(server, { closeDB: async () => { events.push("closeDB"); } });
  const response = fetch(url);
  await new Promise((resolve) => setTimeout(resolve, 50)); // request is now in flight
  h.signals.emit("SIGTERM");
  release();
  assert.equal(await (await response).text(), "done");
  await h.stop();
  assert.deepEqual(events, ["response", "closeDB"], "pool closes only after HTTP drained");
});

test("a hung request is cut off after the grace period so shutdown still finishes", async () => {
  const { server, url } = await listen(() => { /* never responds */ });
  const h = harness(server, { graceMs: 50 });
  const response = fetch(url).catch((error) => error);
  await new Promise((resolve) => setTimeout(resolve, 30));
  h.signals.emit("SIGTERM");
  await h.stop();
  assert.ok((await response) instanceof Error, "the hung connection was closed");
  assert.deepEqual(h.events, ["closeDB", "stopped"]);
});

test("repeated signals run shutdown once", async () => {
  const { server } = await listen((_req, res) => res.end("ok"));
  let closes = 0;
  const h = harness(server, { closeDB: async () => { closes += 1; } });
  h.signals.emit("SIGTERM");
  h.signals.emit("SIGINT");
  await Promise.all([h.stop(), h.stop()]);
  assert.equal(closes, 1);
});

test("a failing pool close is reported as an unsuccessful stop", async () => {
  const { server } = await listen((_req, res) => res.end("ok"));
  const h = harness(server, { closeDB: async () => { throw new Error("pool"); } });
  h.signals.emit("SIGTERM");
  await h.stop();
  assert.deepEqual(h.events, ["stopped:pool"]);
});

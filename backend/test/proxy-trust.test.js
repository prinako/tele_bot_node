import { test } from "node:test";
import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { createApp } from "../src/app.js";
import { parseTrustProxy } from "../src/security/proxyTrust.js";

// Task 12 (docs/codebase-analysis-tasks.md): the login throttle (10 attempts
// per client per minute) must key on the real client behind trusted proxies,
// and must never believe X-Forwarded-For from an address that is not trusted.
// Requests here come from 127.0.0.1, playing the admin panel's nginx.

const salt = "ab".repeat(16);
const baseConfig = {
  nodeEnv: "development", botApiToken: "test-service-token-".repeat(3),
  adminPasswordHash: `${salt}:${scryptSync("right-password-long", salt, 64).toString("hex")}`,
  corsOrigins: ["http://localhost:3001"], cookieSecure: false,
};

async function serve(t, trustProxy) {
  const app = createApp({ config: { ...baseConfig, trustProxy }, dbQuery: async () => ({ rows: [], rowCount: 0 }) });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  // One wrong-password login attempt, optionally with a forwarded-for chain.
  return async (forwardedFor) => (await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseConfig.corsOrigins[0],
      ...(forwardedFor && { "X-Forwarded-For": forwardedFor }) },
    body: JSON.stringify({ password: "wrong" }),
  })).status;
}
const exhaust = async (attempt, forwardedFor) => {
  for (let i = 0; i < 10; i++) assert.equal(await attempt(forwardedFor), 401);
};

test("TRUST_PROXY accepts IPs, CIDR subnets and named ranges; unset trusts none", () => {
  assert.equal(parseTrustProxy(""), false);
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy(" , "), false);
  assert.deepEqual(parseTrustProxy("172.18.0.0/16, 192.168.1.10"), ["172.18.0.0/16", "192.168.1.10"]);
  assert.deepEqual(parseTrustProxy("loopback,uniquelocal,fd00::/8,::1"), ["loopback", "uniquelocal", "fd00::/8", "::1"]);
});

test("TRUST_PROXY refuses trust-everything, hop counts and malformed entries", () => {
  for (const value of ["true", "false", "1", "2", "*", "172.18.0.0/33", "fd00::/129", "300.1.1.1", "10.0.0.0/8/1", "proxy.lan", "10.0.0.0/"]) {
    assert.throws(() => parseTrustProxy(value), /TRUST_PROXY must be/, value);
  }
  // The app refuses to build with an invalid value (the backend will not start).
  assert.throws(() => createApp({ config: { ...baseConfig, trustProxy: "true" } }), /TRUST_PROXY must be/);
});

test("default (unset): one shared bucket, X-Forwarded-For ignored", async (t) => {
  const attempt = await serve(t, "");
  await exhaust(attempt, "198.51.100.1");
  assert.equal(await attempt("198.51.100.2"), 429, "a different forwarded client shares the bucket");
});

test("trusting the local proxy: each real client gets its own bucket", async (t) => {
  const attempt = await serve(t, "127.0.0.1");
  await exhaust(attempt, "198.51.100.1");
  assert.equal(await attempt("198.51.100.1"), 429, "the client that failed 10 times is limited");
  assert.equal(await attempt("198.51.100.2"), 401, "another client is not locked out");
});

test("a direct caller that is not a trusted proxy cannot fake its IP", async (t) => {
  // 127.0.0.1 is not in the list, so its X-Forwarded-For is not believed.
  const attempt = await serve(t, "10.9.9.9");
  await exhaust(attempt, "198.51.100.1");
  assert.equal(await attempt("198.51.100.2"), 429, "rotating the header does not escape the limit");
});

test("two hops (nginx + reverse proxy): the client is found and forged earlier entries are ignored", async (t) => {
  // nginx (127.0.0.1) received the request from the reverse proxy 192.0.2.10,
  // which received it from the browser 198.51.100.1.
  const attempt = await serve(t, "127.0.0.1, 192.0.2.10");
  await exhaust(attempt, "198.51.100.1, 192.0.2.10");
  assert.equal(await attempt("198.51.100.1, 192.0.2.10"), 429);
  // The browser prepends a fake address: the rightmost untrusted entry is still it.
  assert.equal(await attempt("203.0.113.99, 198.51.100.1, 192.0.2.10"), 429);
  assert.equal(await attempt("198.51.100.2, 192.0.2.10"), 401, "a different browser has its own bucket");
});

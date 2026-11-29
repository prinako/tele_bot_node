import { vi } from "vitest";

// Replaces fetch with a router of canned responses, recording each request.
// routes: { "METHOD /path": { status, body } | (request) => ({ status, body }) }
// Unknown routes fail the test loudly instead of hitting the network.
export function mockFetch(routes) {
  const requests = [];
  const fetch = vi.fn(async (url, init = {}) => {
    const method = init.method || "GET";
    const path = new URL(url, "http://panel.test").pathname;
    const request = { method, path, init, body: init.body ? JSON.parse(init.body) : undefined };
    requests.push(request);
    const route = routes[`${method} ${path}`];
    if (!route) throw new Error(`Unexpected request in test: ${method} ${path}`);
    const { status = 200, body } = typeof route === "function" ? route(request) : route;
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status, headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetch);
  return requests;
}

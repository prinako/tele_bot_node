import { describe, expect, it, vi } from "vitest";
import { mockFetch } from "./fetchMock.js";
import { getPixKeys, login, updatePix } from "../src/api/backendClient.js";

describe("API client", () => {
  it("sends the session cookie and JSON, and returns the parsed body", async () => {
    const requests = mockFetch({ "PATCH /api/pix/k1": { body: { id: "k1", pix: "new" } } });
    await expect(updatePix("k1", { pix: "new" })).resolves.toEqual({ id: "k1", pix: "new" });
    expect(requests[0].init.credentials).toBe("include");
    expect(requests[0].init.headers["Content-Type"]).toBe("application/json");
    expect(requests[0].body).toEqual({ pix: "new" });
  });

  it("a 401 signals an expired session and throws the server's message", async () => {
    mockFetch({ "GET /api/admin/pix": { status: 401, body: { error: "Authentication required" } } });
    const expired = vi.fn();
    window.addEventListener("auth-required", expired);
    await expect(getPixKeys()).rejects.toThrow("Authentication required");
    window.removeEventListener("auth-required", expired);
    expect(expired).toHaveBeenCalledOnce();
  });

  it("other errors keep the server's reason and do not end the session", async () => {
    mockFetch({ "PATCH /api/pix/k1": { status: 409, body: { error: "PIX could not be updated" } } });
    const expired = vi.fn();
    window.addEventListener("auth-required", expired);
    await expect(updatePix("k1", { pix: "dup" })).rejects.toThrow("PIX could not be updated");
    window.removeEventListener("auth-required", expired);
    expect(expired).not.toHaveBeenCalled();
  });

  it("an error without a JSON body falls back to the status code", async () => {
    mockFetch({ "POST /api/auth/login": { status: 502 } });
    await expect(login("x")).rejects.toThrow("Request failed: 502");
  });
});

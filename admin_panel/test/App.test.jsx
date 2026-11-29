import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockFetch } from "./fetchMock.js";

// main.jsx renders the whole app into #root when imported, as in the browser.
describe("App shell", () => {
  it("without a session shows the login page; signing in opens the workspace", async () => {
    document.body.innerHTML = '<div id="root"></div>';
    let signedIn = false;
    mockFetch({
      "GET /api/auth/me": () => (signedIn
        ? { body: { role: "admin", telegramId: null } }
        : { status: 401, body: { error: "Authentication required" } }),
      "POST /api/auth/login": () => { signedIn = true; return { body: { role: "admin" } }; },
      // The dashboard's first request; its failure is shown inside the page.
      "GET /api/admin/stats": { status: 500, body: { error: "Internal server error" } },
    });
    await import("../src/main.jsx");

    await userEvent.type(await screen.findByLabelText("Admin password"), "correct horse battery");
    await userEvent.click(screen.getByRole("button", { name: /sign in to workspace/i }));

    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    expect(within(nav).getAllByRole("link").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /sign out/i })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeTruthy();
  });
});

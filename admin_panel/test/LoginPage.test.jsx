import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockFetch } from "./fetchMock.js";
import LoginPage from "../src/pages/LoginPage.jsx";

describe("LoginPage", () => {
  it("signs in with the typed password and clears the field", async () => {
    const requests = mockFetch({ "POST /api/auth/login": { body: { role: "admin" } } });
    const onLogin = vi.fn();
    render(<LoginPage onLogin={onLogin} />);
    const field = screen.getByLabelText("Admin password");
    await userEvent.type(field, "correct horse battery");
    await userEvent.click(screen.getByRole("button", { name: /sign in to workspace/i }));
    expect(requests).toHaveLength(1);
    expect(requests[0].body).toEqual({ password: "correct horse battery" });
    expect(onLogin).toHaveBeenCalledWith({ role: "admin" });
    expect(field).toHaveProperty("value", "");
  });

  it("shows the server's reason for a wrong password and stays usable", async () => {
    mockFetch({ "POST /api/auth/login": { status: 401, body: { error: "Invalid credentials" } } });
    const onLogin = vi.fn();
    render(<LoginPage onLogin={onLogin} />);
    await userEvent.type(screen.getByLabelText("Admin password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: /sign in to workspace/i }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Invalid credentials");
    expect(onLogin).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Admin password")).toHaveProperty("disabled", false);
    expect(screen.getByLabelText("Admin password").getAttribute("aria-invalid")).toBe("true");
  });

  it("the eye button shows and hides the password", async () => {
    mockFetch({});
    render(<LoginPage onLogin={() => {}} />);
    const field = screen.getByLabelText("Admin password");
    expect(field.getAttribute("type")).toBe("password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(field.getAttribute("type")).toBe("text");
    await userEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(field.getAttribute("type")).toBe("password");
  });
});

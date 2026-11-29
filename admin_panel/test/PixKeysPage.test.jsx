import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockFetch } from "./fetchMock.js";
import PixKeysPage from "../src/pages/PixKeysPage.jsx";

const key = { id: "k1", pix: "ana@x.com", bank: "Inter", telegramId: 1, owner: { displayName: "Ana" },
  createdAt: "2026-01-01", updatedAt: "2026-01-01" };

describe("PixKeysPage", () => {
  it("loads keys into editable fields and saves an edit", async () => {
    const requests = mockFetch({
      "GET /api/admin/pix": { body: [key] },
      "PATCH /api/pix/k1": ({ body }) => ({ body: { ...key, pix: body.pix } }),
    });
    render(<PixKeysPage />);
    const field = await screen.findByLabelText("PIX key for Ana");
    expect(field).toHaveProperty("value", "ana@x.com");
    await userEvent.clear(field);
    await userEvent.type(field, "ana_new@x.com");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const patch = requests.find((r) => r.method === "PATCH");
    expect(patch.body).toEqual({ pix: "ana_new@x.com" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the backend's reason when a save is rejected (e.g. duplicate key)", async () => {
    mockFetch({
      "GET /api/admin/pix": { body: [key] },
      "PATCH /api/pix/k1": { status: 409, body: { error: "PIX could not be updated" } },
    });
    render(<PixKeysPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "PIX could not be updated");
  });

  it("limits the field to the 140 characters the backend accepts (task 11)", async () => {
    mockFetch({ "GET /api/admin/pix": { body: [key] } });
    render(<PixKeysPage />);
    expect((await screen.findByLabelText("PIX key for Ana")).maxLength).toBe(140);
  });
});

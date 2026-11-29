import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

// Unmount rendered components and restore the real fetch after every test,
// so no test sees another test's DOM or network mock.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

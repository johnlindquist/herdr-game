import { describe, expect, it } from "vitest";
import { isTerminalLocked } from "@/lib/game-state";

describe("terminal transition lock", () => {
  it("locks while a lesson is staging", () => {
    expect(isTerminalLocked(true, null)).toBe(true);
  });

  it("stays locked when setup fails", () => {
    expect(isTerminalLocked(false, "setup failed")).toBe(true);
  });

  it("unlocks only after setup succeeds", () => {
    expect(isTerminalLocked(false, null)).toBe(false);
  });
});

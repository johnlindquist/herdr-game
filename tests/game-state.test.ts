import { describe, expect, it } from "vitest";
import {
  isTerminalLocked,
  terminalRedrawMessages,
} from "@/lib/game-state";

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

  it("nudges one row and restores the measured terminal size", () => {
    expect(terminalRedrawMessages({ cols: 120, rows: 40 })).toEqual([
      "\x1b[RESIZE:120;39]",
      "\x1b[RESIZE:120;40]",
    ]);
  });

  it("never emits an invalid row count", () => {
    expect(terminalRedrawMessages({ cols: 80, rows: 1 })).toEqual([
      "\x1b[RESIZE:80;1]",
      "\x1b[RESIZE:80;2]",
    ]);
  });
});

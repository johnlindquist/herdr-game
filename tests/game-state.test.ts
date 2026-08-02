import { describe, expect, it } from "vitest";
import {
  isTerminalLocked,
  terminalRedrawMessages,
} from "@/lib/game-state";

describe("terminal transition lock", () => {
  it("locks while a lesson is staging", () => {
    expect(isTerminalLocked(true, null, false)).toBe(true);
  });

  it("stays locked when setup fails", () => {
    expect(isTerminalLocked(false, "setup failed", true)).toBe(true);
  });

  it("stays locked until terminal rows have painted", () => {
    expect(isTerminalLocked(false, null, false)).toBe(true);
  });

  it("unlocks only after setup and the first visible terminal paint", () => {
    expect(isTerminalLocked(false, null, true)).toBe(false);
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

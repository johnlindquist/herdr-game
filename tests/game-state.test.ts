import { describe, expect, it } from "vitest";
import {
  isTerminalLocked,
  nextTerminalRetry,
  normalizeTerminalDimensions,
  shouldPassExpectedDetach,
  terminalPresentation,
  terminalRedrawMessages,
  type TerminalConnectionState,
} from "@/lib/game-state";

function connection(
  status: TerminalConnectionState["status"],
  overrides: Partial<TerminalConnectionState> = {}
): TerminalConnectionState {
  return { status, attempt: 0, generation: 1, ...overrides };
}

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
});

describe("terminal dimensions", () => {
  it("preserves ordinary terminal dimensions", () => {
    expect(normalizeTerminalDimensions({ cols: 120, rows: 40 })).toEqual({
      cols: 120,
      rows: 40,
    });
  });

  it("prevents a transient tiny grid from starting the PTY", () => {
    expect(normalizeTerminalDimensions({ cols: 1, rows: 1 })).toEqual({
      cols: 80,
      rows: 24,
    });
  });

  it("uses safe fallbacks and defensive upper bounds", () => {
    expect(normalizeTerminalDimensions({ cols: Number.NaN, rows: Number.NaN })).toEqual({
      cols: 100,
      rows: 30,
    });
    expect(normalizeTerminalDimensions({ cols: 9000, rows: 9000 })).toEqual({
      cols: 300,
      rows: 120,
    });
  });

  it("nudges one row and restores the normalized terminal size", () => {
    expect(terminalRedrawMessages({ cols: 120, rows: 40 })).toEqual([
      "\x1b[RESIZE:120;39]",
      "\x1b[RESIZE:120;40]",
    ]);
    expect(terminalRedrawMessages({ cols: 1, rows: 1 })).toEqual([
      "\x1b[RESIZE:80;25]",
      "\x1b[RESIZE:80;24]",
    ]);
  });
});

describe("terminal recovery policy", () => {
  it("uses bounded automatic retries and eventually exhausts", () => {
    expect(nextTerminalRetry(0)).toEqual({ attempt: 1, delayMs: 500 });
    expect(nextTerminalRetry(1)).toEqual({ attempt: 2, delayMs: 1500 });
    expect(nextTerminalRetry(2)).toEqual({ attempt: 3, delayMs: 3000 });
    expect(nextTerminalRetry(3)).toBeNull();
  });

  it("keeps connecting and retry states busy and locked", () => {
    expect(terminalPresentation(connection("connecting"), false, null)).toMatchObject({
      badge: "CONNECTING",
      busy: true,
      locked: true,
      spinner: true,
    });
    expect(
      terminalPresentation(connection("retry-wait", { attempt: 2, retryInMs: 1500 }), false, null)
    ).toMatchObject({
      badge: "RETRYING",
      busy: true,
      locked: true,
      spinner: true,
      canReconnect: true,
    });
  });

  it("never leaves the exhausted state on an infinite spinner", () => {
    expect(
      terminalPresentation(
        connection("exhausted", { reason: "connection timed out" }),
        false,
        null
      )
    ).toEqual({
      badge: "OFFLINE",
      busy: false,
      locked: true,
      spinner: false,
      title: "Could not open the terminal",
      detail: "connection timed out",
      canReconnect: true,
    });
  });

  it("only reports ready after visible paint has completed", () => {
    expect(terminalPresentation(connection("awaiting-paint"), false, null)).toMatchObject({
      badge: "CONNECTING",
      locked: true,
      title: "Opening the terminal…",
    });
    expect(terminalPresentation(connection("ready"), false, null)).toEqual({
      badge: "LIVE",
      busy: false,
      locked: false,
      spinner: false,
      title: null,
      detail: null,
      canReconnect: false,
    });
  });

  it("keeps exercise staging orthogonal to a healthy connection", () => {
    expect(terminalPresentation(connection("ready"), true, null, "Zoom!")).toMatchObject({
      badge: "LIVE",
      busy: true,
      locked: true,
      title: "Preparing Zoom!…",
    });
  });
});

describe("expected detach intent", () => {
  const intent = { generation: 4, lessonIdx: 33, createdAt: 1000 };

  it("accepts a recent matching detach from the active graduation lesson", () => {
    expect(
      shouldPassExpectedDetach({
        intent,
        generation: 4,
        lessonIdx: 33,
        isDetachLesson: true,
        isActive: true,
        closeCode: 1000,
        closeReason: "herdr exited",
        now: 2500,
      })
    ).toBe(true);
  });

  it("rejects arbitrary, stale, expired, and inactive disconnects", () => {
    const base = {
      intent,
      generation: 4,
      lessonIdx: 33,
      isDetachLesson: true,
      isActive: true,
      closeCode: 1000,
      closeReason: "herdr exited",
      now: 2500,
    };
    expect(shouldPassExpectedDetach({ ...base, intent: null })).toBe(false);
    expect(shouldPassExpectedDetach({ ...base, generation: 5 })).toBe(false);
    expect(shouldPassExpectedDetach({ ...base, lessonIdx: 32 })).toBe(false);
    expect(shouldPassExpectedDetach({ ...base, isDetachLesson: false })).toBe(false);
    expect(shouldPassExpectedDetach({ ...base, isActive: false })).toBe(false);
    expect(shouldPassExpectedDetach({ ...base, closeCode: 1006 })).toBe(false);
    expect(shouldPassExpectedDetach({ ...base, closeReason: "network failure" })).toBe(false);
    expect(shouldPassExpectedDetach({ ...base, now: 7000 })).toBe(false);
  });
});

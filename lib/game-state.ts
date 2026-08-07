export type TerminalDimensions = { cols: number; rows: number };

export const TERMINAL_RETRY_DELAYS_MS = [0, 500, 1500, 3000] as const;
export const TERMINAL_CONNECT_TIMEOUT_MS = 10_000;
export const TERMINAL_PAINT_TIMEOUT_MS = 10_000;
export const DETACH_INTENT_TTL_MS = 5_000;

export type TerminalConnectionStatus =
  | "waiting"
  | "connecting"
  | "awaiting-paint"
  | "retry-wait"
  | "ready"
  | "exhausted"
  | "detached";

export type TerminalConnectionState = {
  status: TerminalConnectionStatus;
  attempt: number;
  generation: number;
  reason?: string;
  retryInMs?: number;
};

export type TerminalPresentation = {
  badge: "LIVE" | "CONNECTING" | "RETRYING" | "OFFLINE";
  busy: boolean;
  locked: boolean;
  spinner: boolean;
  title: string | null;
  detail: string | null;
  canReconnect: boolean;
};

export function normalizeTerminalDimensions(
  dimensions: Partial<TerminalDimensions> | null | undefined
): TerminalDimensions {
  const rawCols = Number(dimensions?.cols);
  const rawRows = Number(dimensions?.rows);
  const cols = Number.isFinite(rawCols) ? Math.trunc(rawCols) : 100;
  const rows = Number.isFinite(rawRows) ? Math.trunc(rawRows) : 30;
  return {
    cols: Math.min(300, Math.max(80, cols)),
    rows: Math.min(120, Math.max(24, rows)),
  };
}

export function nextTerminalRetry(attempt: number): {
  attempt: number;
  delayMs: number;
} | null {
  const nextAttempt = attempt + 1;
  const delayMs = TERMINAL_RETRY_DELAYS_MS[nextAttempt];
  return delayMs === undefined ? null : { attempt: nextAttempt, delayMs };
}

export function terminalPresentation(
  state: TerminalConnectionState,
  staging: boolean,
  stagingError: string | null,
  lessonTitle?: string
): TerminalPresentation {
  if (stagingError) {
    return {
      badge: "OFFLINE",
      busy: false,
      locked: true,
      spinner: false,
      title: "Exercise setup paused",
      detail: stagingError,
      canReconnect: false,
    };
  }
  if (staging) {
    return {
      badge: state.status === "ready" ? "LIVE" : "CONNECTING",
      busy: true,
      locked: true,
      spinner: true,
      title: `Preparing ${lessonTitle ?? "the next exercise"}…`,
      detail: "Terminal input is paused while the exercise gets ready.",
      canReconnect: false,
    };
  }

  switch (state.status) {
    case "ready":
      return {
        badge: "LIVE",
        busy: false,
        locked: false,
        spinner: false,
        title: null,
        detail: null,
        canReconnect: false,
      };
    case "connecting":
    case "waiting":
      return {
        badge: "CONNECTING",
        busy: true,
        locked: true,
        spinner: true,
        title: "Connecting to the terminal…",
        detail: "This should only take a moment.",
        canReconnect: false,
      };
    case "awaiting-paint":
      return {
        badge: "CONNECTING",
        busy: true,
        locked: true,
        spinner: true,
        title: "Opening the terminal…",
        detail: "Input stays paused until the terminal is visibly ready.",
        canReconnect: false,
      };
    case "retry-wait":
      return {
        badge: "RETRYING",
        busy: true,
        locked: true,
        spinner: true,
        title: "Connection interrupted — reconnecting…",
        detail: `Retrying automatically${state.retryInMs ? ` in ${Math.ceil(state.retryInMs / 1000)}s` : ""}.`,
        canReconnect: true,
      };
    case "exhausted":
      return {
        badge: "OFFLINE",
        busy: false,
        locked: true,
        spinner: false,
        title: "Could not open the terminal",
        detail: state.reason ?? "The connection could not be restored automatically.",
        canReconnect: true,
      };
    case "detached":
      return {
        badge: "OFFLINE",
        busy: false,
        locked: true,
        spinner: false,
        title: "Session detached",
        detail: "Finishing the exercises…",
        canReconnect: false,
      };
  }
}

export function isTerminalLocked(
  staging: boolean,
  stagingError: string | null,
  terminalPainted: boolean
): boolean {
  return staging || stagingError !== null || !terminalPainted;
}

export type DetachIntent = {
  generation: number;
  lessonIdx: number;
  createdAt: number;
};

export function shouldPassExpectedDetach({
  intent,
  generation,
  lessonIdx,
  isDetachLesson,
  isActive,
  closeCode,
  closeReason,
  now,
}: {
  intent: DetachIntent | null;
  generation: number;
  lessonIdx: number;
  isDetachLesson: boolean;
  isActive: boolean;
  closeCode: number;
  closeReason: string;
  now: number;
}): boolean {
  return !!(
    intent &&
    isDetachLesson &&
    isActive &&
    intent.generation === generation &&
    intent.lessonIdx === lessonIdx &&
    closeCode === 1000 &&
    closeReason === "herdr exited" &&
    now - intent.createdAt >= 0 &&
    now - intent.createdAt <= DETACH_INTENT_TTL_MS
  );
}

/** A one-row resize nudge makes Herdr redraw after the terminal unlocks. */
export function terminalRedrawMessages(dimensions: TerminalDimensions): [string, string] {
  const { cols, rows } = normalizeTerminalDimensions(dimensions);
  const nudgeRows = rows === 24 ? 25 : rows - 1;
  return [
    `\x1b[RESIZE:${cols};${nudgeRows}]`,
    `\x1b[RESIZE:${cols};${rows}]`,
  ];
}

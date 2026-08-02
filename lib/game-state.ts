export type TerminalDimensions = { cols: number; rows: number };

export function isTerminalLocked(
  staging: boolean,
  stagingError: string | null,
  terminalPainted: boolean
): boolean {
  return staging || stagingError !== null || !terminalPainted;
}

/** A one-row resize nudge makes Herdr redraw after the terminal unlocks. */
export function terminalRedrawMessages({
  cols,
  rows,
}: TerminalDimensions): [string, string] {
  const safeRows = Math.max(2, rows);
  return [
    `\x1b[RESIZE:${cols};${safeRows - 1}]`,
    `\x1b[RESIZE:${cols};${safeRows}]`,
  ];
}

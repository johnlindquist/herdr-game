export function isTerminalLocked(
  staging: boolean,
  stagingError: string | null
): boolean {
  return staging || stagingError !== null;
}

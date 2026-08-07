/**
 * All player-facing UI copy lives here so tests can guarantee it stays free
 * of implementation details (how the exercises are built is nobody's business).
 */

export const BOOT_STEPS = [
  "Rounding up the herd",
  "Waking the shepherd",
  "Preparing your playground",
  "Opening the gate",
] as const;

export const LANDING = {
  tagline:
    "Hands-on exercises for learning herdr, the terminal workspace manager for AI coding agents.",
  cta: "Start the exercises →",
  bootNote: "a private playground, usually ready in a few seconds",
} as const;

export const BOOTING = {
  slowNote: "first boots can take a couple of minutes; usually it's seconds",
  failedPrefix: "boot failed:",
  retry: "Try again",
} as const;

export const BADGES = {
  live: "LIVE",
  offline: "OFFLINE",
  reconnect: "Reconnect",
} as const;

export const TERMINAL = {
  connecting: "Connecting to the terminal…",
  opening: "Opening the terminal…",
  retrying: "Connection interrupted — reconnecting…",
  failed: "Could not open the terminal",
  reconnect: "Reconnect terminal",
} as const;

export const ENDED = {
  title: "You herded it! 🎉",
  blurb:
    "You detached from a live herdr session — the mark of a true shepherd. Install herdr on your own machine with:",
  installCmd: "curl -fsSL https://herdr.dev/install.sh | sh",
  playAgain: "Start over",
} as const;

export const META = {
  title: "learn-herdr — master the herd",
  description:
    "Learn herdr, the terminal workspace manager for AI coding agents, through hands-on exercises in your browser.",
} as const;

/**
 * All player-facing UI copy lives here so tests can guarantee it stays free
 * of implementation details (how the game is built is nobody's business).
 */

export const BOOT_STEPS = [
  "Rounding up the herd",
  "Waking the shepherd",
  "Preparing your playground",
  "Opening the gate",
] as const;

export const LANDING = {
  tagline:
    "An interactive game that teaches you herdr — the terminal workspace manager for AI coding agents. No install, no simulation: a real, live herdr session opens right in your browser, and every exercise is checked against what you actually do.",
  bullets: [
    "🐑 hands-on lessons",
    "⌨️ every default keybinding",
    "🧪 exercises verified live as you play",
    "⚡ tabs · panes · workspaces · zoom · CLI",
  ],
  cta: "Start the game →",
  bootNote: "sets up a private playground just for you — usually a few seconds",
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

export const ENDED = {
  title: "You herded it! 🎉",
  blurb:
    "You detached from a live herdr session — the mark of a true shepherd. Install herdr on your own machine with:",
  installCmd: "curl -fsSL https://herdr.dev/install.sh | sh",
  playAgain: "Play again",
} as const;

export const META = {
  title: "learn-herdr — master the herd",
  description:
    "Learn herdr, the terminal workspace manager for AI coding agents, in an interactive hands-on game — right in your browser.",
} as const;

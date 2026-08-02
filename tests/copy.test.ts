import { describe, it, expect } from "vitest";
import { LESSONS } from "@/lib/lessons";
import * as COPY from "@/lib/copy";
import { PLAYGROUND_BASHRC, SETUP_SH } from "@/lib/sandbox-files";

/**
 * Players should never see how the game is built. No terminal-emulator,
 * VM/container, or hosting-stack vocabulary in any player-facing string.
 */
const BANNED =
  /\b(wterm|micro-?vms?|vms?|containers?|sandbox(es)?|websockets?|wasm|vercel|linux|node-pty|pty|zig|next\.?js)\b/i;

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === "object")
    Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

describe("player-facing copy hides the tech stack", () => {
  it("lesson stories, tasks, hints and keys are clean", () => {
    for (const l of LESSONS) {
      for (const text of [l.title, l.story, l.task, l.hint ?? "", ...l.keys]) {
        expect(text, `${l.id}: "${text}"`).not.toMatch(BANNED);
      }
    }
  });

  it("landing / boot / badge / ended / meta copy is clean", () => {
    for (const text of collectStrings(COPY)) {
      expect(text, `copy: "${text}"`).not.toMatch(BANNED);
      expect(text, `copy: "${text}"`).not.toMatch(/\bgame\b/i);
    }
  });
});

describe("playground shell identity", () => {
  it("prompt is themed as shepherd@herd", () => {
    expect(PLAYGROUND_BASHRC).toContain("shepherd@herd");
  });

  it("player-visible playground README avoids stack vocabulary", () => {
    const readme = SETUP_SH.split("<<'EOF'")[1]?.split("EOF")[0] ?? "";
    expect(readme.length).toBeGreaterThan(10);
    expect(readme).not.toMatch(BANNED);
  });
});

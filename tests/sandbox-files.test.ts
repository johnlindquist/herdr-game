import { describe, expect, it } from "vitest";
import {
  BRIDGE_SOURCE,
  MOCK_AGENT_SH,
  isSafeStageCommand,
} from "@/lib/sandbox-files";

describe("bridge command boundary", () => {
  it.each([
    ["workspace", "create", "--label", "camp-2"],
    ["workspace", "close", "workspace-123"],
    ["workspace", "focus", "workspace:123"],
    ["tab", "create", "--workspace", "workspace-123"],
    ["tab", "close", "tab-123"],
    ["tab", "focus", "tab:123"],
    ["pane", "zoom", "--current", "--off"],
    ["pane", "split", "--current", "--direction", "right"],
    ["pane", "split", "--current", "--direction", "down"],
    ["pane", "close", "pane-123"],
  ])("allows the exact staging command %j", (...args) => {
    expect(isSafeStageCommand(args)).toBe(true);
  });

  it.each([
    ["pane", "run", "--current", "rm", "-rf", "/"],
    ["pane", "split", "--current", "--direction", "left"],
    ["workspace", "create", "--label", "not-a-camp"],
    ["workspace", "close", "victim;touch /tmp/pwned"],
    ["tab", "create", "--label", "arbitrary"],
    ["agent", "prompt", "reviewer", "do anything"],
    ["api", "snapshot"],
    [],
  ])("rejects the command %j", (...args) => {
    expect(isSafeStageCommand(args)).toBe(false);
  });

  it("allows browser preflights for the staging POST", () => {
    expect(BRIDGE_SOURCE).toContain('Access-Control-Allow-Methods", "GET, POST, OPTIONS"');
  });

  it("keeps agent setup fixed instead of exposing agent commands through /herdr", () => {
    expect(isSafeStageCommand(["agent", "start", "anything"])).toBe(false);
    expect(BRIDGE_SOURCE).toContain('mode !== "ready" && mode !== "claude-blocked"');
  });

  it("floors initial PTY dimensions and bounds resize input", () => {
    expect(BRIDGE_SOURCE).toContain("Math.max(80, safeCols)");
    expect(BRIDGE_SOURCE).toContain("Math.max(24, safeRows)");
    expect(BRIDGE_SOURCE).toContain("p.resize(dimensions.cols, dimensions.rows)");
  });

  it("closes inert and failed terminal connections with diagnostic reasons", () => {
    expect(BRIDGE_SOURCE).toContain('ws.close(4408, "initial resize timeout")');
    expect(BRIDGE_SOURCE).toContain('ws.close(4500, "herdr launch failed")');
    expect(BRIDGE_SOURCE).toContain('ws.close(1000, "herdr exited")');
    expect(BRIDGE_SOURCE).toContain('ws.close(1011, "terminal bridge error")');
    expect(BRIDGE_SOURCE).toContain("if (cleaned) return");
  });
});

describe("credential-free practice agents", () => {
  it("supports the canonical Claude and Codex executable names", () => {
    expect(MOCK_AGENT_SH).toContain("codex|claude");
    expect(MOCK_AGENT_SH).toContain('HERDR_AGENT="$kind"');
  });

  it("reports deterministic idle, working, and blocked lifecycle states", () => {
    for (const state of ["idle", "working", "blocked"]) {
      expect(MOCK_AGENT_SH).toContain(`report ${state}`);
    }
    expect(MOCK_AGENT_SH).toContain('if [ "$prompt" = "/block" ]');
  });

  it("does not reference provider credentials or model endpoints", () => {
    expect(MOCK_AGENT_SH).not.toMatch(/API_KEY|AUTH_TOKEN|oauth|https?:\/\//i);
  });
});

import { Sandbox } from "@vercel/sandbox";
import {
  BRIDGE_SOURCE,
  BRIDGE_PACKAGE_JSON,
  HERDR_CONFIG_TOML,
  MOCK_AGENT_SH,
  PLAYGROUND_BASHRC,
  SETUP_SH,
} from "./sandbox-files";

export const BRIDGE_PORT = 3001;
const SANDBOX_TIMEOUT_MS = 25 * 60 * 1000; // one play session

function credentials() {
  if (process.env.VERCEL_TOKEN && process.env.VERCEL_TEAM_ID && process.env.VERCEL_PROJECT_ID) {
    return {
      token: process.env.VERCEL_TOKEN,
      teamId: process.env.VERCEL_TEAM_ID,
      projectId: process.env.VERCEL_PROJECT_ID,
    };
  }
  return {};
}

export async function writeSandboxFiles(sandbox: Sandbox) {
  await sandbox.writeFiles([
    { path: "bridge/bridge.cjs", content: Buffer.from(BRIDGE_SOURCE, "utf-8") },
    { path: "bridge/package.json", content: Buffer.from(BRIDGE_PACKAGE_JSON, "utf-8") },
    { path: "bridge/setup.sh", content: Buffer.from(SETUP_SH, "utf-8") },
    { path: "bridge/config.toml", content: Buffer.from(HERDR_CONFIG_TOML, "utf-8") },
    { path: "bridge/mock-agent", content: Buffer.from(MOCK_AGENT_SH, "utf-8") },
  ]);
}

export async function coldProvision(sandbox: Sandbox) {
  await writeSandboxFiles(sandbox);
  const setup = await sandbox.runCommand({
    cmd: "bash",
    args: ["bridge/setup.sh"],
    stderr: process.stderr,
    stdout: process.stdout,
  });
  if (setup.exitCode !== 0) {
    throw new Error(`sandbox setup failed with exit code ${setup.exitCode}`);
  }
}

export async function startBridge(sandbox: Sandbox) {
  // Re-write the bridge script so snapshot-based sandboxes always run the
  // latest bridge code even if the snapshot is older than this deploy.
  await sandbox.writeFiles([
    { path: "bridge/bridge.cjs", content: Buffer.from(BRIDGE_SOURCE, "utf-8") },
    { path: "bridge/config.toml", content: Buffer.from(HERDR_CONFIG_TOML, "utf-8") },
    { path: "bridge/bashrc", content: Buffer.from(PLAYGROUND_BASHRC, "utf-8") },
    { path: "bridge/mock-agent", content: Buffer.from(MOCK_AGENT_SH, "utf-8") },
  ]);
  await sandbox.runCommand({
    cmd: "bash",
    args: [
      "-c",
      'mkdir -p "$HOME/.config/herdr" "$HOME/.local/share/herdr-game/agents" && cp bridge/config.toml "$HOME/.config/herdr/config.toml" && cp bridge/bashrc "$HOME/.bashrc" && cp bridge/mock-agent "$HOME/.local/share/herdr-game/agents/fake-agent" && chmod 755 "$HOME/.local/share/herdr-game/agents/fake-agent" && ln -sfn fake-agent "$HOME/.local/share/herdr-game/agents/claude" && ln -sfn fake-agent "$HOME/.local/share/herdr-game/agents/codex" && printf \'[ -f ~/.bashrc ] && . ~/.bashrc\\n\' > "$HOME/.bash_profile" && (sudo hostname herd 2>/dev/null || true)',
    ],
  });
  await sandbox.runCommand({
    cmd: "node",
    args: ["bridge/bridge.cjs"],
    detached: true,
  });

  const base = sandbox.domain(BRIDGE_PORT);
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/healthz`, { cache: "no-store" });
      if (res.ok) return base;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("bridge did not become healthy in time");
}

export type ProvisionResult = {
  sandboxName: string;
  url: string;
  cold: boolean;
};

export async function provisionHerdrSandbox(): Promise<ProvisionResult> {
  const snapshotId = process.env.HERDR_SNAPSHOT_ID;
  const creds = credentials();

  if (snapshotId) {
    try {
      const sandbox = await Sandbox.create({
        ...creds,
        source: { type: "snapshot", snapshotId },
        timeout: SANDBOX_TIMEOUT_MS,
        ports: [BRIDGE_PORT],
      });
      const url = await startBridge(sandbox);
      return { sandboxName: sandbox.name, url, cold: false };
    } catch (err) {
      console.error("snapshot boot failed, falling back to cold boot:", err);
    }
  }

  const sandbox = await Sandbox.create({
    ...creds,
    runtime: "node24",
    timeout: SANDBOX_TIMEOUT_MS,
    ports: [BRIDGE_PORT],
  });
  await coldProvision(sandbox);
  const url = await startBridge(sandbox);
  return { sandboxName: sandbox.name, url, cold: true };
}

// Files injected into the Vercel Sandbox that hosts the real herdr instance.

const HERDR_ID = String.raw`[A-Za-z0-9._:-]+`;

/** Exact command shapes used by lesson staging. Nothing else is executable over HTTP. */
export const SAFE_STAGE_COMMAND_PATTERNS = [
  String.raw`^workspace\x00create\x00--label\x00camp-\d+$`,
  String.raw`^workspace\x00(?:close|focus)\x00${HERDR_ID}$`,
  String.raw`^tab\x00create\x00--workspace\x00${HERDR_ID}$`,
  String.raw`^tab\x00(?:close|focus)\x00${HERDR_ID}$`,
  String.raw`^pane\x00zoom\x00--current\x00--off$`,
  String.raw`^pane\x00split\x00--current\x00--direction\x00(?:right|down)$`,
  String.raw`^pane\x00close\x00${HERDR_ID}$`,
];

export function isSafeStageCommand(args: unknown): args is string[] {
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) return false;
  const encoded = args.join("\0");
  return SAFE_STAGE_COMMAND_PATTERNS.some((source) => new RegExp(source).test(encoded));
}

const RUNTIME_STAGE_PATTERNS = JSON.stringify(SAFE_STAGE_COMMAND_PATTERNS);

/**
 * PTY <-> WebSocket bridge + herdr state-check endpoint.
 * Runs inside the sandbox on port 3001.
 *  - GET  /healthz          -> "ok"
 *  - GET  /check            -> { ok, snapshot } from `herdr api snapshot`
 *  - WS   /term             -> PTY running the real herdr TUI
 */
export const BRIDGE_SOURCE = String.raw`
const http = require("http");
const { execFile } = require("child_process");
const path = require("path");
const os = require("os");
const { WebSocketServer } = require("ws");
const pty = require("node-pty");

const PORT = 3001;
const HOME = os.homedir();
const HERDR = path.join(HOME, ".local", "bin", "herdr");
const PLAYGROUND = path.join(HOME, "playground");
const PRACTICE_AGENTS = path.join(HOME, ".local", "share", "herdr-game", "agents");
const SAFE_STAGE_COMMANDS = ${RUNTIME_STAGE_PATTERNS}.map((source) => new RegExp(source));

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
}

function execHerdr(args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(
      HERDR,
      args,
      { env: process.env, timeout, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout) => resolve({
        ok: !err,
        stdout: String(stdout || ""),
        error: err ? String(err.message) : undefined,
      })
    );
  });
}

function resultOf(run) {
  if (!run.ok) throw new Error(run.error || "herdr command failed");
  const parsed = JSON.parse(run.stdout);
  if (parsed.error) throw new Error(parsed.error.message || "herdr API error");
  return parsed.result;
}

async function agentList() {
  const result = resultOf(await execHerdr(["agent", "list"]));
  return Array.isArray(result.agents) ? result.agents : [];
}

async function ensurePracticeAgents(mode) {
  const snapshot = resultOf(await execHerdr(["api", "snapshot"])).snapshot;
  const focusedTabId = snapshot.focused_tab_id;
  const candidates = snapshot.panes.filter(
    (pane) => pane.tab_id === focusedTabId && pane.pane_id !== snapshot.focused_pane_id
  );
  if (candidates.length < 2) throw new Error("practice agents need two available panes");

  let agents = await agentList();
  for (const spec of [
    { name: "codex-demo", kind: "codex" },
    { name: "claude-demo", kind: "claude" },
  ]) {
    if (!agents.some((agent) => agent.name === spec.name)) {
      const pane = candidates.find(
        (candidate) => !agents.some((agent) => agent.pane_id === candidate.pane_id)
      );
      if (!pane) throw new Error("no clean pane is available for a practice agent");
      resultOf(await execHerdr([
        "agent", "start", spec.name,
        "--kind", spec.kind,
        "--pane", pane.pane_id,
        "--timeout", "12000",
      ], 18000));
      agents = await agentList();
    }
  }

  const claude = agents.find((agent) => agent.name === "claude-demo");
  if (!claude) throw new Error("claude practice agent was not detected");

  if (mode === "ready" && claude.agent_status === "blocked") {
    resultOf(await execHerdr(["agent", "send-keys", "claude-demo", "enter"]));
    resultOf(await execHerdr([
      "agent", "wait", "claude-demo",
      "--until", "idle", "--until", "done", "--timeout", "8000",
    ], 12000));
  }
  if (mode === "claude-blocked" && claude.agent_status !== "blocked") {
    resultOf(await execHerdr([
      "agent", "prompt", "claude-demo", "/block",
      "--wait", "--until", "blocked", "--timeout", "8000",
    ], 12000));
  }

  return agentList();
}

const server = http.createServer((req, res) => {
  cors(res);
  const url = req.url || "/";
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (url.startsWith("/healthz")) {
    res.setHeader("Content-Type", "text/plain");
    res.end("ok");
    return;
  }
  if (url.startsWith("/check")) {
    execFile(
      HERDR,
      ["api", "snapshot"],
      { env: process.env, timeout: 5000, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout) => {
        res.setHeader("Content-Type", "application/json");
        if (err) {
          res.end(JSON.stringify({ ok: false, error: String(err && err.message) }));
          return;
        }
        try {
          const parsed = JSON.parse(stdout);
          const snap = parsed && parsed.result ? parsed.result.snapshot : null;
          res.end(JSON.stringify({ ok: true, snapshot: snap }));
        } catch (e) {
          res.end(JSON.stringify({ ok: false, error: "parse-failure" }));
        }
      }
    );
    return;
  }
  if (url.startsWith("/agents") && req.method === "GET") {
    res.setHeader("Content-Type", "application/json");
    agentList()
      .then((agents) => res.end(JSON.stringify({ ok: true, agents })))
      .catch((err) => res.end(JSON.stringify({ ok: false, error: String(err.message || err) })));
    return;
  }
  if (url.startsWith("/agent-transcript/") && req.method === "GET") {
    const name = url.split("?")[0].slice("/agent-transcript/".length);
    res.setHeader("Content-Type", "application/json");
    if (name !== "codex-demo" && name !== "claude-demo") {
      res.statusCode = 404;
      res.end(JSON.stringify({ ok: false, error: "unknown practice agent" }));
      return;
    }
    execHerdr([
      "agent", "read", name,
      "--source", "recent-unwrapped", "--lines", "40", "--format", "text",
    ])
      .then((run) => {
        if (!run.ok) throw new Error(run.error || "agent read failed");
        res.end(JSON.stringify({ ok: true, text: run.stdout }));
      })
      .catch((err) => {
        res.statusCode = 500;
        res.end(JSON.stringify({ ok: false, error: String(err.message || err) }));
      });
    return;
  }
  // Fixed, credential-free agent lab. The request selects a known state; it
  // never supplies executable names, prompts, pane ids, or arbitrary args.
  if (url.startsWith("/agent-lab") && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024) req.destroy();
    });
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      let mode;
      try {
        mode = JSON.parse(body || "{}").mode;
      } catch (err) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: "bad json" }));
        return;
      }
      if (mode !== "ready" && mode !== "claude-blocked") {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: "unknown agent lab mode" }));
        return;
      }
      ensurePracticeAgents(mode)
        .then((agents) => res.end(JSON.stringify({ ok: true, agents })))
        .catch((err) => {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(err.message || err) }));
        });
    });
    return;
  }
  // Lesson stage-setter: run an allow-listed herdr CLI command so the game
  // can shape session state (splits, tabs, workspaces) before an exercise.
  if (url.startsWith("/herdr") && req.method === "POST") {
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 64 * 1024) req.destroy();
    });
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      let args;
      try {
        args = JSON.parse(body || "{}").args;
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: "bad json" }));
        return;
      }
      const encoded = Array.isArray(args) && args.every((arg) => typeof arg === "string")
        ? args.join("\0")
        : "";
      if (!SAFE_STAGE_COMMANDS.some((pattern) => pattern.test(encoded))) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: "command is not an approved lesson setup operation" }));
        return;
      }
      execFile(
        HERDR,
        args,
        { env: process.env, timeout: 5000, maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          res.end(
            JSON.stringify({
              ok: !err,
              stdout: String(stdout || ""),
              error: err ? String(err.message) : undefined,
            })
          );
        }
      );
    });
    return;
  }
  res.statusCode = 404;
  res.end("not found");
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  socket.on("error", () => {});
  if ((req.url || "").startsWith("/term")) {
    wss.handleUpgrade(req, socket, head, (ws) => handleTerm(ws));
  } else {
    socket.destroy();
  }
});

function normalizeDimensions(cols, rows) {
  const safeCols = Number.isFinite(cols) ? Math.trunc(cols) : 100;
  const safeRows = Number.isFinite(rows) ? Math.trunc(rows) : 30;
  return {
    cols: Math.min(300, Math.max(80, safeCols)),
    rows: Math.min(120, Math.max(24, safeRows)),
  };
}

function handleTerm(ws) {
  let p = null;
  let cleaned = false;
  const initialResizeTimer = setTimeout(() => {
    if (!p && ws.readyState === 1) ws.close(4408, "initial resize timeout");
  }, 5000);

  function cleanupPty() {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(initialResizeTimer);
    const activePty = p;
    p = null;
    if (activePty) {
      try {
        activePty.kill();
      } catch (e) {}
    }
  }

  function spawnHerdr(cols, rows) {
    if (cleaned) return;
    const dimensions = normalizeDimensions(cols, rows);
    clearTimeout(initialResizeTimer);
    try {
      p = pty.spawn(HERDR, [], {
        name: "xterm-256color",
        cols: dimensions.cols,
        rows: dimensions.rows,
        cwd: PLAYGROUND,
        env: Object.assign({}, process.env, {
          HOME,
          TERM: "xterm-256color",
          SHELL: "/bin/bash",
          LANG: "en_US.UTF-8",
          PATH: PRACTICE_AGENTS + ":" + path.join(HOME, ".local", "bin") + ":" + (process.env.PATH || ""),
        }),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (ws.readyState === 1) {
        ws.send("\r\n\x1b[31mfailed to launch herdr: " + msg + "\x1b[0m\r\n");
        ws.close(4500, "herdr launch failed");
      }
      return;
    }
    const spawnedPty = p;
    spawnedPty.onData((d) => {
      if (!cleaned && ws.readyState === 1) ws.send(d);
    });
    spawnedPty.onExit(() => {
      if (p === spawnedPty) p = null;
      try {
        if (!cleaned && ws.readyState === 1) {
          ws.send("\r\n\x1b[90m[herdr detached — session preserved]\x1b[0m\r\n");
          ws.close(1000, "herdr exited");
        }
      } catch (e) {}
    });
  }

  ws.on("message", (msg) => {
    if (cleaned) return;
    const input = typeof msg === "string" ? msg : msg.toString("utf-8");
    if (input.startsWith("\x1b[RESIZE:")) {
      const m = input.match(/^\x1b\[RESIZE:(\d+);(\d+)\]$/);
      if (m) {
        const dimensions = normalizeDimensions(
          parseInt(m[1], 10),
          parseInt(m[2], 10)
        );
        if (!p) spawnHerdr(dimensions.cols, dimensions.rows);
        else p.resize(dimensions.cols, dimensions.rows);
        return;
      }
    }
    if (p) p.write(input);
  });

  ws.on("error", () => {
    cleanupPty();
    if (ws.readyState === 1) ws.close(1011, "terminal bridge error");
  });
  ws.on("close", cleanupPty);
}

server.listen(PORT, () => {
  console.log("herdr bridge listening on " + PORT);
});
`;

export const BRIDGE_PACKAGE_JSON = JSON.stringify(
  {
    name: "herdr-bridge",
    private: true,
    dependencies: {
      "node-pty": "^1.0.0",
      ws: "^8.18.0",
    },
  },
  null,
  2
);

/**
 * Shell identity for the playground. Replaces the default
 * `vercel-sandbox@<id>` prompt with a themed one.
 */
export const PLAYGROUND_BASHRC = String.raw`# learn-herdr playground shell
[ -f /etc/bashrc ] && . /etc/bashrc
export PS1='\[\e[38;5;42m\]shepherd@herd\[\e[0m\]:\[\e[38;5;110m\]\W\[\e[0m\]\$ '
alias ll='ls -la'
`;

/**
 * Credential-free stand-in for the Claude Code and Codex terminal apps.
 * Herdr still performs real process detection and agent lifecycle control; this
 * program only replaces paid model inference with a deterministic transcript.
 */
export const MOCK_AGENT_SH = String.raw`#!/bin/sh
set -u

kind=$(basename "$0")
case "$kind" in
  codex|claude) ;;
  *) printf 'unsupported practice agent: %s\n' "$kind" >&2; exit 64 ;;
esac

: "$HERDR_PANE_ID"
export HERDR_AGENT="$kind"
source_id="custom:learn-herdr-$kind"
seq=0

report() {
  seq=$((seq + 1))
  herdr pane report-agent "$HERDR_PANE_ID" \
    --source "$source_id" \
    --agent "$kind" \
    --state "$1" \
    --seq "$seq" >/dev/null 2>&1 || true
}

show_idle() {
  printf '\033]0;✳ %s practice agent\007' "$kind"
  report idle
  printf '\n[%s practice agent] ready — no model or account is connected\n❯ ' "$kind"
}

show_working() {
  printf '\033]0;⠋ %s practice agent\007' "$kind"
  report working
  printf '\n[%s practice agent] deterministic turn started\n' "$kind"
}

show_blocked() {
  if [ "$kind" = codex ]; then
    printf '\033]0;Action Required\007'
    printf 'Approval needed. Press Enter to approve or Esc to cancel.\n'
  else
    printf '\033]0;✳ claude practice agent\007'
    printf 'Bash command\nDo you want to proceed?\n❯ 1. Yes\n  2. No\nEsc to cancel\n'
  fi
  report blocked
}

show_idle
while IFS= read -r prompt; do
  if [ -z "$prompt" ]; then
    # Enter dismissed a permission prompt. Remove the stale modal text before
    # the bundled screen detector evaluates the returned idle state.
    printf '\033[2J\033[H'
  fi
  show_working
  printf 'prompt: %s\n' "$prompt"
  sleep 1
  if [ "$prompt" = "/block" ]; then
    show_blocked
  else
    printf 'practice response: acknowledged %s\n' "$prompt"
    show_idle
  fi
done
`;

/** herdr config: skip onboarding + background update checks, keep default keys. */
export const HERDR_CONFIG_TOML = `onboarding = false

[update]
version_check = false
manifest_check = false

[ui.toast]
delivery = "herdr"
`;

/** Cold-start provisioning script (also used to build the snapshot). */
export const SETUP_SH = String.raw`set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
echo "[setup] bridge dir: $SCRIPT_DIR  home: $HOME"
echo "[setup] installing build tools"
sudo dnf install -y gcc-c++ make python3 git >/dev/null
echo "[setup] installing herdr"
curl -fsSL https://herdr.dev/install.sh | sh
echo "[setup] configuring herdr"
mkdir -p "$HOME/.config/herdr"
cp "$SCRIPT_DIR/config.toml" "$HOME/.config/herdr/config.toml"
echo "[setup] installing bridge deps"
cd "$SCRIPT_DIR"
npm install --no-audit --no-fund --loglevel=error
echo "[setup] preparing playground"
mkdir -p "$HOME/playground"
cd "$HOME/playground"
git init -q -b main 2>/dev/null || true
git config user.email "player@learn-herdr.dev"
git config user.name "Herdr Player"
cat > README.md <<'EOF'
# herdr playground

Welcome to your very own herdr playground.
It's a real shell — run anything you like.

Try:
  ls
  herdr pane list
  herdr api snapshot
EOF
printf 'hello from the herd\n' > hello.txt
git add -A && git commit -qm "playground init" || true
echo "[setup] done"
`;

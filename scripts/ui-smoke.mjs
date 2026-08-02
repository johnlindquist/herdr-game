#!/usr/bin/env node
import { spawnSync } from "node:child_process";

const base = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const session = "herdr-ui-smoke";

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function browser(args, { allowFailure = false, input } = {}) {
  let result;
  for (let attempt = 1; attempt <= 4; attempt++) {
    result = spawnSync(
      "agent-browser",
      ["--session", session, ...args],
      {
        encoding: "utf8",
        input,
        timeout: 210_000,
      }
    );
    const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    const retryable = /Resource temporarily unavailable|daemon may be busy|Failed to connect/i.test(detail);
    if (result.status === 0 || !retryable || attempt === 4) break;
    sleep(attempt * 500);
  }
  if (!allowFailure && result.status !== 0) {
    const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`agent-browser ${args.join(" ")} failed${detail ? `:\n${detail}` : ""}`);
  }
  return result.stdout.trim();
}

function waitFor(expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const output = browser(
      ["eval", "--stdin"],
      { allowFailure: true, input: `Boolean(${expression})` }
    );
    if (output === "true") return;
    sleep(250);
  }
  const diagnostic = browser(
    ["eval", "--stdin"],
    {
      allowFailure: true,
      input: `(() => {
        const shell = document.querySelector('[data-terminal-state]');
        const term = shell?.querySelector('.wterm');
        const rows = Array.from(term?.querySelectorAll('.term-row') ?? []);
        return {
          state: shell?.dataset.terminalState,
          rows: rows.length,
          nonBlankRows: rows.filter((row) => row.textContent.trim().length > 0).length,
          violations: globalThis.__terminalRenderViolations ?? 0,
          badge: Array.from(document.querySelectorAll('header span')).map((node) => node.textContent).find((text) => text === 'LIVE' || text === 'OFFLINE'),
        };
      })();`,
    }
  );
  throw new Error(`timed out waiting for ${label}: ${diagnostic || "browser unavailable"}`);
}

const hasVisibleTerminal = `
  (() => {
    const shell = document.querySelector('[data-terminal-state]');
    const term = shell?.querySelector('.wterm');
    const rows = term ? Array.from(term.querySelectorAll('.term-row')) : [];
    const rect = term?.getBoundingClientRect();
    return shell?.dataset.terminalState === 'ready' &&
      !!rect && rect.width > 100 && rect.height > 100 &&
      rows.length > 0 && rows.some((row) => row.textContent.trim().length > 0) &&
      (globalThis.__terminalRenderViolations ?? 0) === 0;
  })()
`;

try {
  browser(["close"], { allowFailure: true });
  browser(["open", base]);
  browser(["set", "viewport", "1686", "1178", "2"]);
  browser(["reload"]);
  browser(
    ["eval", "--stdin"],
    {
      input: `(() => {
        globalThis.__terminalRenderViolations = 0;
        globalThis.__terminalRenderAudit = setInterval(() => {
          const shell = document.querySelector('[data-terminal-state]');
          if (shell?.dataset.terminalState !== 'ready') return;
          const rows = Array.from(shell.querySelectorAll('.wterm .term-row'));
          if (!rows.some((row) => row.textContent.trim().length > 0)) {
            globalThis.__terminalRenderViolations += 1;
          }
        }, 16);
        return true;
      })();`,
    }
  );
  browser(["wait", "--text", "Start the exercises →"]);
  browser([
    "wait",
    "--fn",
    `document.querySelector('img[alt="Herdr"]')?.complete && document.querySelector('img[alt="Herdr"]')?.naturalWidth > 0 && !document.body.innerText.match(/\\bgame\\b/i)`,
    "--timeout",
    "10000",
  ]);
  browser(["find", "text", "Start the exercises →", "click", "--exact"]);
  waitFor(hasVisibleTerminal, 180_000, "the initial painted terminal");

  browser(["find", "text", "Zoom!", "click", "--exact"]);
  waitFor(
    `document.querySelector('[data-terminal-state]')?.dataset.terminalState === 'loading' && document.querySelector('.wterm')?.parentElement?.hasAttribute('inert')`,
    5_000,
    "the locked transition state"
  );
  waitFor(hasVisibleTerminal, 30_000, "the repainted terminal after transition");

  const evidence = browser(
    ["eval", "--stdin"],
    {
      input: `(() => {
        const term = document.querySelector('.wterm');
        const rows = Array.from(term?.querySelectorAll('.term-row') ?? []);
        const rect = term?.getBoundingClientRect();
        return {
          lesson: document.querySelector('h2')?.textContent,
          state: document.querySelector('[data-terminal-state]')?.dataset.terminalState,
          width: rect?.width,
          height: rect?.height,
          rows: rows.length,
          nonBlankRows: rows.filter((row) => row.textContent.trim().length > 0).length,
          blankReadyViolations: globalThis.__terminalRenderViolations ?? 0,
        };
      })();`,
    }
  );
  console.log(`PASS ui-terminal-render ${evidence}`);
} finally {
  browser(
    ["eval", "--stdin"],
    {
      allowFailure: true,
      input: `(async () => {
        const sandboxName = document.querySelector('main[data-sandbox-name]')?.dataset.sandboxName;
        if (!sandboxName) return { stopped: false, reason: 'no sandbox name' };
        const response = await fetch('/api/sandbox/stop', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sandboxName }),
        });
        return { stopped: response.ok, sandboxName };
      })();`,
    }
  );
  browser(["close"], { allowFailure: true });
}

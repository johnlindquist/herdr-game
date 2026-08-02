#!/usr/bin/env node
import { spawnSync } from "node:child_process";

const base = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const session = "herdr-ui-smoke";

function browser(args, { allowFailure = false, input } = {}) {
  const result = spawnSync(
    "agent-browser",
    ["--session", session, ...args],
    {
      encoding: "utf8",
      input,
      timeout: 210_000,
    }
  );
  if (!allowFailure && result.status !== 0) {
    const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`agent-browser ${args.join(" ")} failed${detail ? `:\n${detail}` : ""}`);
  }
  return result.stdout.trim();
}

const hasVisibleTerminal = `
  (() => {
    const shell = document.querySelector('[data-terminal-state]');
    const term = shell?.querySelector('.wterm');
    const rows = term ? Array.from(term.querySelectorAll('.term-row')) : [];
    const rect = term?.getBoundingClientRect();
    return shell?.dataset.terminalState === 'ready' &&
      !!rect && rect.width > 100 && rect.height > 100 &&
      rows.length > 0 && rows.some((row) => row.textContent.trim().length > 0);
  })()
`;

try {
  browser(["close"], { allowFailure: true });
  browser(["open", base]);
  browser(["set", "viewport", "1686", "1178", "2"]);
  browser(["reload"]);
  browser(["wait", "--text", "Start the game →"]);
  browser(["find", "text", "Start the game →", "click", "--exact"]);
  browser(["wait", "--fn", hasVisibleTerminal, "--timeout", "180000"]);

  browser(["find", "text", "Zoom!", "click", "--exact"]);
  browser([
    "wait",
    "--fn",
    `document.querySelector('[data-terminal-state]')?.dataset.terminalState === 'loading' && document.querySelector('.wterm')?.parentElement?.hasAttribute('inert')`,
    "--timeout",
    "5000",
  ]);
  browser(["wait", "--fn", hasVisibleTerminal, "--timeout", "30000"]);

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
        };
      })();`,
    }
  );
  console.log(`PASS ui-terminal-render ${evidence}`);
} finally {
  browser(["close"], { allowFailure: true });
}

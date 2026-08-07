#!/usr/bin/env node
import { spawnSync } from "node:child_process";

const base = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const session = `herdr-ui-smoke-${process.pid}`;
const injectConnectionFaults = /^https?:\/\/(localhost|127\.0\.0\.1)(?::|\/|$)/.test(base);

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

let primaryError = null;
let teardownError = null;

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
        globalThis.__terminalConnectionStates = [];
        globalThis.__termSockets = [];
        globalThis.__failAllTermSockets = false;
        globalThis.__sandboxName = null;
        const nativeFetch = globalThis.fetch.bind(globalThis);
        globalThis.fetch = async (...args) => {
          const response = await nativeFetch(...args);
          const input = args[0];
          const url = typeof input === 'string' ? input : input?.url;
          const init = args[1];
          const method = (init?.method || (typeof input !== 'string' ? input?.method : 'GET') || 'GET').toUpperCase();
          if (url?.endsWith('/api/sandbox') && method === 'POST' && response.ok) {
            response.clone().json().then((body) => {
              if (body?.sandboxName) globalThis.__sandboxName = body.sandboxName;
            }).catch(() => {});
          }
          return response;
        };
        globalThis.__terminalRenderAudit = setInterval(() => {
          const main = document.querySelector('main[data-sandbox-name]');
          if (main?.dataset.sandboxName) globalThis.__sandboxName = main.dataset.sandboxName;
          const shell = document.querySelector('[data-terminal-state]');
          const connection = shell?.dataset.terminalConnection;
          if (connection && globalThis.__terminalConnectionStates.at(-1) !== connection) {
            globalThis.__terminalConnectionStates.push(connection);
          }
          if (shell?.dataset.terminalState !== 'ready') return;
          const rows = Array.from(shell.querySelectorAll('.wterm .term-row'));
          if (!rows.some((row) => row.textContent.trim().length > 0)) {
            globalThis.__terminalRenderViolations += 1;
          }
        }, 16);

        if (${injectConnectionFaults}) {
          const NativeWebSocket = globalThis.WebSocket;
          let firstTerminalSocket = true;
          globalThis.WebSocket = class SmokeWebSocket extends NativeWebSocket {
            constructor(...args) {
              super(...args);
              const isTerminal = String(args[0]).endsWith('/term');
              if (!isTerminal) return;
              globalThis.__termSockets.push(this);
              this.addEventListener('open', () => {
                if (firstTerminalSocket || globalThis.__failAllTermSockets) {
                  firstTerminalSocket = false;
                  setTimeout(() => this.close(4100, 'ui smoke injected failure'), 0);
                }
              });
            }
          };
        }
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

  if (injectConnectionFaults) {
    waitFor(
      `(globalThis.__termSockets?.length ?? 0) >= 2 && globalThis.__terminalConnectionStates?.includes('retry-wait')`,
      15_000,
      "automatic recovery from the injected first connection failure"
    );

    browser(
      ["eval", "--stdin"],
      {
        input: `(() => {
          const socket = globalThis.__termSockets?.at(-1);
          if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error('no healthy socket to close');
          socket.close(4101, 'ui smoke healthy-socket interruption');
          return true;
        })();`,
      }
    );
    waitFor(
      `document.querySelector('[data-terminal-connection]')?.dataset.terminalConnection !== 'ready'`,
      5_000,
      "the recovery state after a healthy socket closes"
    );
    waitFor(hasVisibleTerminal, 30_000, "automatic recovery from a later disconnect");

    browser(
      ["eval", "--stdin"],
      {
        input: `(() => {
          globalThis.__failAllTermSockets = true;
          const socket = globalThis.__termSockets?.at(-1);
          if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error('no socket for exhaustion test');
          socket.close(4102, 'ui smoke exhaustion');
          return true;
        })();`,
      }
    );
    waitFor(
      `document.querySelector('[data-terminal-connection]')?.dataset.terminalConnection === 'exhausted' && document.querySelector('[data-terminal-state]')?.getAttribute('aria-busy') === 'false' && Array.from(document.querySelectorAll('button')).some((button) => button.textContent.trim() === 'Reconnect terminal')`,
      60_000,
      "a non-spinning terminal recovery action after retries exhaust"
    );
    browser(["eval", "globalThis.__failAllTermSockets = false; true"]);
    browser(["find", "text", "Reconnect terminal", "click", "--exact"]);
    waitFor(hasVisibleTerminal, 30_000, "manual recovery after retry exhaustion");
  }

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
          connectionStates: globalThis.__terminalConnectionStates ?? [],
          socketAttempts: globalThis.__termSockets?.length ?? 0,
        };
      })();`,
    }
  );
  console.log(`PASS ui-terminal-render ${evidence}`);
} catch (error) {
  primaryError = error;
} finally {
  try {
    browser(
      ["eval", "--stdin"],
      {
        input: `(async () => {
          clearInterval(globalThis.__terminalRenderAudit);
          const sandboxName = globalThis.__sandboxName || document.querySelector('main[data-sandbox-name]')?.dataset.sandboxName;
          if (!sandboxName) return { stopped: false, reason: 'no sandbox was provisioned' };
          const response = await fetch('/api/sandbox/stop', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sandboxName }),
          });
          if (!response.ok) throw new Error('sandbox teardown failed (' + response.status + ')');
          return { stopped: true, sandboxName };
        })();`,
      }
    );
  } catch (error) {
    teardownError = error;
  } finally {
    browser(["close"], { allowFailure: true });
  }
}

if (primaryError) {
  if (teardownError) console.error(`WARN ui-smoke teardown also failed: ${teardownError.message}`);
  throw primaryError;
}
if (teardownError) throw teardownError;

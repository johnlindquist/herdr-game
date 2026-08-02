#!/usr/bin/env node
/**
 * learn-herdr smoke test — exercises every backend scenario against a
 * running deployment (local dev or production).
 *
 *   node scripts/smoke.mjs                          # -> http://localhost:3000
 *   node scripts/smoke.mjs https://learn-herdr-xi.vercel.app
 *
 * Scenarios:
 *   1. boot           POST /api/sandbox returns a session
 *   2. health         bridge /healthz responds
 *   3. attach         WS /term streams the herdr TUI
 *   4. identity       prompt is shepherd@herd (no vercel-sandbox leak)
 *   5. check          /check returns a well-formed live snapshot
 *   6. exercise-tab   prefix+c creates a tab (state-verified lesson path)
 *   7. stage          POST /herdr shapes session state (lesson setup path)
 *   8. exercise-combo prefix+v then prefix+z -> split + zoomed (advanced path)
 *   9. agent-lab      Claude/Codex practice agents are genuinely detected
 *  10. agent-prompt   prompt/wait drives Codex working -> idle
 *  11. agent-blocked  Claude reaches blocked and is resolved with logical keys
 *  12. agent-read     Herdr reads the deterministic Codex transcript
 *  13. detach         prefix+q closes the stream (graduation path)
 *  14. teardown       POST /api/sandbox/stop succeeds
 */

const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const results = [];
let failed = false;

function report(name, ok, detail = "") {
  results.push({ name, ok, detail });
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Remove ANSI escape/control sequences so text matching sees what a player sees. */
function stripAnsi(s) {
  return s
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
    .replace(/\x1b\][^\x07]*\x07/g, "")
    .replace(/\x1b[()][0-9A-B]/g, "");
}

async function getSnapshot(url) {
  try {
    const res = await fetch(`${url}/check`, { cache: "no-store" });
    const body = await res.json();
    return body.ok ? body.snapshot : null;
  } catch {
    return null;
  }
}

async function pollSnapshot(url, pred, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const s = await getSnapshot(url);
    if (s && pred(s)) return s;
    await sleep(1000);
  }
  return null;
}

async function getAgents(url) {
  try {
    const res = await fetch(`${url}/agents`, { cache: "no-store" });
    const body = await res.json();
    return body.ok && Array.isArray(body.agents) ? body.agents : null;
  } catch {
    return null;
  }
}

async function pollAgents(url, pred, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const agents = await getAgents(url);
    if (agents && pred(agents)) return agents;
    await sleep(300);
  }
  return null;
}

async function postHerdr(url, args) {
  const res = await fetch(`${url}/herdr`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ args }),
  });
  return res.json();
}

async function main() {
  console.log(`smoke target: ${BASE}\n`);

  // 1. boot
  let session = null;
  try {
    const res = await fetch(`${BASE}/api/sandbox`, { method: "POST" });
    const body = await res.json();
    if (res.ok && body.url && body.sandboxName) session = body;
    report("boot", !!session, session ? `${session.sandboxName} (cold=${session.cold})` : `status ${res.status}`);
  } catch (err) {
    report("boot", false, String(err));
  }
  if (!session) return finish();

  const url = session.url;

  // 2. health
  try {
    const res = await fetch(`${url}/healthz`, { cache: "no-store" });
    report("health", res.ok && (await res.text()).includes("ok"));
  } catch (err) {
    report("health", false, String(err));
  }

  // 3+4. attach & identity
  let ws = null;
  let output = "";
  let closed = false;
  try {
    ws = new WebSocket(url.replace(/^https:/, "wss:") + "/term");
    ws.onmessage = (e) => {
      if (typeof e.data === "string") output += e.data;
    };
    ws.onclose = () => {
      closed = true;
    };
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error("ws error"));
      setTimeout(() => reject(new Error("ws open timeout")), 15000);
    });
    ws.send("\x1b[RESIZE:110;30]");
    await sleep(8000);
    report("attach", output.length > 2000, `${output.length} bytes of TUI output`);
    const visible = stripAnsi(output);
    const hasIdentity = visible.includes("shepherd@herd");
    const leaks = visible.includes("vercel-sandbox");
    report("identity", hasIdentity && !leaks, hasIdentity ? (leaks ? "identity ok but vercel-sandbox leaked" : "prompt is shepherd@herd") : "shepherd@herd not found in prompt");
  } catch (err) {
    report("attach", false, String(err));
    report("identity", false, "no terminal output");
  }

  // 5. check snapshot shape
  const snap0 = await pollSnapshot(url, (s) => Array.isArray(s.workspaces) && s.workspaces.length >= 1);
  report(
    "check",
    !!snap0 && Array.isArray(snap0.tabs) && Array.isArray(snap0.panes) && Array.isArray(snap0.layouts) && !!snap0.version,
    snap0 ? `herdr ${snap0.version}: ${snap0.workspaces.length} ws / ${snap0.tabs.length} tabs / ${snap0.panes.length} panes` : "no snapshot"
  );

  const send = (s) => ws && ws.readyState === 1 && ws.send(s);

  // 6. exercise-tab: prefix+c (+Enter for the name prompt) -> tab_count >= 2
  if (ws && ws.readyState === 1) {
    send("\x02");
    await sleep(350);
    send("c");
    await sleep(1200);
    send("\r");
    const s = await pollSnapshot(url, (x) => {
      const ws1 = x.workspaces.find((w) => w.workspace_id === x.focused_workspace_id) ?? x.workspaces[0];
      return (ws1?.tab_count ?? 1) >= 2;
    });
    report("exercise-tab", !!s, s ? "prefix+c created a tab (live state verified)" : "tab_count never reached 2");
  } else {
    report("exercise-tab", false, "no live connection");
  }

  // 7. stage: the lesson-setup endpoint drives one exact, approved herdr action
  try {
    const workspaceId = snap0?.focused_workspace_id;
    const beforeTabs = snap0?.tabs.filter((t) => t.workspace_id === workspaceId).length ?? 0;
    const res = await fetch(`${url}/herdr`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ args: ["tab", "create", "--workspace", workspaceId] }),
    });
    const body = await res.json();
    const staged = body.ok
      ? await pollSnapshot(
          url,
          (x) => x.tabs.filter((t) => t.workspace_id === workspaceId).length > beforeTabs
        )
      : null;
    report("stage", !!staged, staged ? "created a tab via /herdr (lesson staging path)" : body.error || "no staged tab");
  } catch (err) {
    report("stage", false, String(err));
  }

  // 8. exercise-combo: prefix+v then prefix+z -> split + zoom
  if (ws && ws.readyState === 1) {
    send("\x02");
    await sleep(350);
    send("v");
    const split = await pollSnapshot(url, (x) => {
      const t = x.tabs.find((tb) => tb.tab_id === x.focused_tab_id) ?? x.tabs.find((tb) => tb.focused);
      return (t?.pane_count ?? 1) >= 2;
    });
    send("\x02");
    await sleep(350);
    send("z");
    const zoomed = await pollSnapshot(url, (x) => x.layouts.some((l) => l.zoomed === true));
    report("exercise-combo", !!split && !!zoomed, `split=${!!split} zoom=${!!zoomed}`);
  } else {
    report("exercise-combo", false, "no live connection");
  }

  // 9. agent-lab: prepare three panes, then start both deterministic agents
  let labReady = false;
  try {
    let agentSnap = await getSnapshot(url);
    const focusedTab = () =>
      agentSnap?.tabs.find((tab) => tab.tab_id === agentSnap.focused_tab_id) ??
      agentSnap?.tabs.find((tab) => tab.focused);
    if (agentSnap?.layouts.some((layout) => layout.zoomed)) {
      await postHerdr(url, ["pane", "zoom", "--current", "--off"]);
      await sleep(500);
      agentSnap = await getSnapshot(url);
    }
    while ((focusedTab()?.pane_count ?? 0) < 3) {
      const body = await postHerdr(url, [
        "pane", "split", "--current", "--direction", "down",
      ]);
      if (!body.ok) throw new Error(body.error || "could not create agent pane");
      await sleep(500);
      agentSnap = await getSnapshot(url);
    }
    const res = await fetch(`${url}/agent-lab`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "ready" }),
    });
    const body = await res.json();
    const agents = body.ok ? await getAgents(url) : null;
    const codex = agents?.find((agent) => agent.name === "codex-demo");
    const claude = agents?.find((agent) => agent.name === "claude-demo");
    labReady = !!(
      codex?.agent === "codex" && codex.interactive_ready &&
      claude?.agent === "claude" && claude.interactive_ready
    );
    report(
      "agent-lab",
      labReady,
      labReady
        ? `codex=${codex.agent_status} claude=${claude.agent_status}`
        : body.error || "practice agents were not detected"
    );
  } catch (err) {
    report("agent-lab", false, String(err));
  }

  // 10. agent-prompt: real Herdr prompt/wait observes a lifecycle transition
  if (labReady && ws && ws.readyState === 1) {
    const before = await getAgents(url);
    const beforeSeq = before?.find((agent) => agent.name === "codex-demo")?.state_change_seq ?? 0;
    send('herdr agent prompt codex-demo "smoke hello" --wait --until idle --until done --timeout 10000\r');
    const prompted = await pollAgents(
      url,
      (agents) => {
        const agent = agents.find((item) => item.name === "codex-demo");
        return !!agent && (agent.state_change_seq ?? 0) > beforeSeq &&
          (agent.agent_status === "idle" || agent.agent_status === "done");
      },
      15000
    );
    report("agent-prompt", !!prompted, prompted ? "Codex practice turn returned idle" : "no completed Codex transition");
  } else {
    report("agent-prompt", false, "agent lab unavailable");
  }

  // 11. agent-blocked: Claude blocks, then logical Enter resolves it
  if (labReady && ws && ws.readyState === 1) {
    send('herdr agent prompt claude-demo "/block" --wait --until blocked --timeout 10000\r');
    const blocked = await pollAgents(
      url,
      (agents) => agents.some(
        (agent) => agent.name === "claude-demo" && agent.agent_status === "blocked"
      ),
      15000
    );
    if (blocked) {
      send("herdr agent send-keys claude-demo enter && herdr agent wait claude-demo --until idle --until done --timeout 10000\r");
    }
    const resolved = blocked
      ? await pollAgents(
          url,
          (agents) => agents.some(
            (agent) => agent.name === "claude-demo" &&
              (agent.agent_status === "idle" || agent.agent_status === "done")
          ),
          15000
        )
      : null;
    report("agent-blocked", !!blocked && !!resolved, `blocked=${!!blocked} resolved=${!!resolved}`);
  } else {
    report("agent-blocked", false, "agent lab unavailable");
  }

  // 12. agent-read: read the pane transcript through Herdr's agent facade
  if (labReady && ws && ws.readyState === 1) {
    send("herdr agent read codex-demo --source recent-unwrapped --lines 20 --format text\r");
    await sleep(1000);
    let transcript = "";
    try {
      const res = await fetch(`${url}/agent-transcript/codex-demo`, { cache: "no-store" });
      const body = await res.json();
      transcript = body.ok ? body.text : "";
    } catch {}
    const found = transcript.includes("practice response: acknowledged smoke hello");
    report("agent-read", found, found ? "deterministic Codex transcript returned" : "expected transcript text missing");
  } else {
    report("agent-read", false, "agent lab unavailable");
  }

  // 13. detach: prefix+q closes the stream
  if (ws && ws.readyState === 1) {
    send("\x02");
    await sleep(350);
    send("q");
    const deadline = Date.now() + 10000;
    while (!closed && Date.now() < deadline) await sleep(300);
    report("detach", closed, closed ? "stream closed after prefix+q" : "stream still open");
  } else {
    report("detach", false, "no live connection");
  }

  // 14. teardown
  try {
    const res = await fetch(`${BASE}/api/sandbox/stop`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sandboxName: session.sandboxName }),
    });
    const body = await res.json();
    report("teardown", res.ok && body.ok === true);
  } catch (err) {
    report("teardown", false, String(err));
  }

  finish();
}

function finish() {
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} scenarios passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

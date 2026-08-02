// Reconciles the live herdr session to a lesson's declared starting state
// (LessonSetup) using the herdr CLI exposed by the playground bridge.

import {
  focusedTab,
  focusedWorkspace,
  type HerdrAgent,
  type HerdrSnapshot,
  type LessonSetup,
} from "./lessons";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchSnapshot(baseUrl: string): Promise<HerdrSnapshot | null> {
  try {
    const res = await fetch(`${baseUrl}/check`, { cache: "no-store" });
    const body = await res.json();
    return body.ok ? (body.snapshot as HerdrSnapshot) : null;
  } catch {
    return null;
  }
}

export async function fetchAgents(baseUrl: string): Promise<HerdrAgent[] | null> {
  try {
    const res = await fetch(`${baseUrl}/agents`, { cache: "no-store" });
    const body = await res.json();
    return body.ok && Array.isArray(body.agents) ? (body.agents as HerdrAgent[]) : null;
  } catch {
    return null;
  }
}

export async function runHerdr(baseUrl: string, args: string[]): Promise<void> {
  const res = await fetch(`${baseUrl}/herdr`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ args }),
  });
  const body = await res.json();
  if (!res.ok || !body.ok) {
    throw new Error(body.error || `lesson setup command failed (${res.status})`);
  }
}

async function stageAgentLab(
  baseUrl: string,
  mode: NonNullable<LessonSetup["agentLab"]>
): Promise<void> {
  const res = await fetch(`${baseUrl}/agent-lab`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  const body = await res.json();
  if (!res.ok || !body.ok) {
    throw new Error(body.error || `agent practice setup failed (${res.status})`);
  }
}

/**
 * Bring the live session to the lesson's starting state and return the
 * resulting snapshot (the lesson baseline). Setup is bounded and fails loudly
 * rather than enabling an exercise whose required state was never reached.
 */
export async function stageLesson(
  baseUrl: string,
  setup: LessonSetup | undefined
): Promise<HerdrSnapshot | null> {
  if (!setup) return fetchSnapshot(baseUrl);

  let waits = 0;
  for (let step = 0; step < 24; step++) {
    const s = await fetchSnapshot(baseUrl);
    if (!s) {
      // herdr may still be attaching; wait briefly, then give up gracefully
      if (++waits > 10) return null;
      await sleep(1000);
      continue;
    }

    const mutate = async (args: string[]) => {
      await runHerdr(baseUrl, args);
      await sleep(350);
    };

    // 1. workspace count
    if (setup.workspaces != null) {
      if (s.workspaces.length < setup.workspaces) {
        await mutate(["workspace", "create", "--label", `camp-${s.workspaces.length + 1}`]);
        continue;
      }
      if (s.workspaces.length > setup.workspaces) {
        const victim = [...s.workspaces]
          .reverse()
          .find((w) => w.workspace_id !== s.focused_workspace_id);
        if (victim) {
          await mutate(["workspace", "close", victim.workspace_id]);
          continue;
        }
      }
    }

    // 2. focused workspace
    if (setup.focusWorkspace != null) {
      const target =
        s.workspaces.find((w) => w.number === setup.focusWorkspace) ??
        s.workspaces[setup.focusWorkspace - 1];
      if (target && target.workspace_id !== s.focused_workspace_id) {
        await mutate(["workspace", "focus", target.workspace_id]);
        continue;
      }
    }

    const ws = focusedWorkspace(s);

    // 3. tab count in the focused workspace
    if (setup.tabs != null && ws) {
      const wsTabs = s.tabs.filter((t) => t.workspace_id === ws.workspace_id);
      if (wsTabs.length < setup.tabs) {
        await mutate(["tab", "create", "--workspace", ws.workspace_id]);
        continue;
      }
      if (wsTabs.length > setup.tabs) {
        const victim = [...wsTabs].reverse().find((t) => t.tab_id !== s.focused_tab_id);
        if (victim) {
          await mutate(["tab", "close", victim.tab_id]);
          continue;
        }
      }
    }

    // 4. focused tab
    if (setup.focusTab != null && ws) {
      const wsTabs = s.tabs.filter((t) => t.workspace_id === ws.workspace_id);
      const target = wsTabs.find((t) => t.number === setup.focusTab);
      if (target && target.tab_id !== s.focused_tab_id) {
        await mutate(["tab", "focus", target.tab_id]);
        continue;
      }
    }

    const tab = focusedTab(s);

    // 5. unzoom before adjusting panes
    if (setup.unzoom && tab) {
      const layout = s.layouts.find((l) => l.tab_id === tab.tab_id);
      if (layout?.zoomed) {
        await mutate(["pane", "zoom", "--current", "--off"]);
        continue;
      }
    }

    // 6. pane count in the focused tab
    if (setup.panes != null && tab) {
      if (tab.pane_count < setup.panes) {
        const dir = tab.pane_count % 2 === 1 ? "right" : "down";
        await mutate(["pane", "split", "--current", "--direction", dir]);
        continue;
      }
      if (tab.pane_count > setup.panes) {
        const layout = s.layouts.find((l) => l.tab_id === tab.tab_id);
        const victim = layout?.panes.find(
          (p) => p.pane_id !== s.focused_pane_id && !p.focused
        );
        if (victim) {
          await mutate(["pane", "close", victim.pane_id]);
          continue;
        }
      }
    }

    if (setup.agentLab) {
      await stageAgentLab(baseUrl, setup.agentLab);
    }
    return s; // everything satisfied
  }
  throw new Error("lesson setup did not reach the required starting state");
}

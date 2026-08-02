import { describe, it, expect } from "vitest";
import { LESSONS, CHAPTERS, TOTAL_XP, matchesChain } from "@/lib/lessons";
import { snap, freshSnap } from "./helpers";

const PFX = "\x02";

function lesson(id: string) {
  const l = LESSONS.find((x) => x.id === id);
  if (!l) throw new Error(`no lesson ${id}`);
  return l;
}

function statePass(id: string) {
  const l = lesson(id);
  if (l.check.type !== "state") throw new Error(`${id} is not a state lesson`);
  return l.check.pass;
}

function agentPass(id: string) {
  const l = lesson(id);
  if (l.check.type !== "agent") throw new Error(`${id} is not an agent lesson`);
  return l.check.pass;
}

describe("curriculum integrity", () => {
  it("has unique ids", () => {
    const ids = LESSONS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every lesson has copy, keys, and positive XP", () => {
    for (const l of LESSONS) {
      expect(l.title.length, l.id).toBeGreaterThan(0);
      expect(l.story.length, l.id).toBeGreaterThan(10);
      expect(l.task.length, l.id).toBeGreaterThan(10);
      expect(l.keys.length, l.id).toBeGreaterThan(0);
      expect(l.xp, l.id).toBeGreaterThan(0);
    }
  });

  it("TOTAL_XP is the sum of lesson XP", () => {
    expect(TOTAL_XP).toBe(LESSONS.reduce((a, l) => a + l.xp, 0));
  });

  it("ends with the detach lesson in the Graduation chapter", () => {
    const last = LESSONS[LESSONS.length - 1];
    expect(last.id).toBe("detach");
    expect(last.chapter).toBe("Graduation");
    expect(last.check.type).toBe("disconnect");
    expect(CHAPTERS[CHAPTERS.length - 1]).toBe("Graduation");
  });

  it("orders Advanced and Agents immediately before Graduation", () => {
    const adv = LESSONS.filter((l) => l.chapter === "Advanced");
    const agents = LESSONS.filter((l) => l.chapter === "Agents");
    expect(adv.length).toBeGreaterThanOrEqual(4);
    expect(agents.length).toBeGreaterThanOrEqual(5);
    expect(CHAPTERS.slice(-3)).toEqual(["Advanced", "Agents", "Graduation"]);
    expect(adv.some((l) => l.check.type === "keychain")).toBe(true);
    expect(agents.some((l) => l.check.type === "agent")).toBe(true);
  });

  it("keyseq/keychain sequences are non-empty and prefix-driven where expected", () => {
    for (const l of LESSONS) {
      if (l.check.type === "keyseq") {
        expect(l.check.seqs.length, l.id).toBeGreaterThan(0);
        for (const s of l.check.seqs) expect(s.length, l.id).toBeGreaterThan(0);
      }
      if (l.check.type === "keychain") {
        expect(l.check.chain.length, l.id).toBeGreaterThanOrEqual(2);
        for (const s of l.check.chain) expect(s.startsWith(PFX), l.id).toBe(true);
      }
      if (l.check.type === "inputchain") {
        expect(l.check.chain.length, l.id).toBeGreaterThanOrEqual(2);
        for (const s of l.check.chain) expect(s.length, l.id).toBeGreaterThan(0);
      }
    }
  });
});

describe("matchesChain", () => {
  const chain = [PFX + "v", PFX + "\t", PFX + "z", PFX + "z", PFX + "x"];

  it("passes when chords appear in order", () => {
    const buf = chain.join("");
    expect(matchesChain(buf, chain)).toBe(true);
  });

  it("passes with noise between chords", () => {
    const buf = "ls\r" + PFX + "v" + "hello" + PFX + "\t" + PFX + "z" + "x" + PFX + "z" + PFX + "x";
    expect(matchesChain(buf, chain)).toBe(true);
  });

  it("fails when order is wrong", () => {
    const buf = PFX + "z" + PFX + "v" + PFX + "\t" + PFX + "z" + PFX + "x";
    expect(matchesChain(buf, chain)).toBe(false);
  });

  it("fails when a chord is missing", () => {
    const buf = PFX + "v" + PFX + "\t" + PFX + "z" + PFX + "x";
    expect(matchesChain(buf, chain)).toBe(false);
  });

  it("does not reuse one occurrence for repeated chords", () => {
    expect(matchesChain(PFX + "z", [PFX + "z", PFX + "z"])).toBe(false);
    expect(matchesChain(PFX + "z" + PFX + "z", [PFX + "z", PFX + "z"])).toBe(true);
  });
});

describe("tab lessons (live-state checks)", () => {
  const twoTabs = snap([
    {
      id: "w1",
      label: "playground",
      number: 1,
      focused: true,
      tabs: [
        { id: "w1:t1", label: "1", number: 1 },
        { id: "w1:t2", label: "2", number: 2, focused: true },
      ],
    },
  ]);

  it("tab-new passes when a tab was added vs baseline", () => {
    expect(statePass("tab-new")(twoTabs, freshSnap())).toBe(true);
    expect(statePass("tab-new")(twoTabs, twoTabs)).toBe(false);
    expect(statePass("tab-new")(freshSnap(), freshSnap())).toBe(false);
  });

  it("tab-prev requires tab 1 focused among 2+ tabs", () => {
    const onTab1 = snap([
      {
        id: "w1",
        label: "playground",
        number: 1,
        focused: true,
        tabs: [
          { id: "w1:t1", label: "1", number: 1, focused: true },
          { id: "w1:t2", label: "2", number: 2 },
        ],
      },
    ]);
    expect(statePass("tab-prev")(onTab1, null)).toBe(true);
    expect(statePass("tab-prev")(twoTabs, null)).toBe(false); // still on tab 2
    expect(statePass("tab-prev")(freshSnap(), null)).toBe(false); // only one tab
  });

  it("tab-next requires tab 2 focused", () => {
    expect(statePass("tab-next")(twoTabs, null)).toBe(true);
    expect(statePass("tab-next")(freshSnap(), null)).toBe(false);
  });

  it("tab-rename requires a label change vs baseline", () => {
    const renamed = snap([
      {
        id: "w1",
        label: "playground",
        number: 1,
        focused: true,
        tabs: [
          { id: "w1:t1", label: "1", number: 1 },
          { id: "w1:t2", label: "herd", number: 2, focused: true },
        ],
      },
    ]);
    expect(statePass("tab-rename")(renamed, twoTabs)).toBe(true);
    expect(statePass("tab-rename")(twoTabs, twoTabs)).toBe(false);
  });

  it("tab-close passes when the tab count dropped vs baseline", () => {
    expect(statePass("tab-close")(freshSnap(), twoTabs)).toBe(true);
    expect(statePass("tab-close")(twoTabs, twoTabs)).toBe(false);
    expect(statePass("tab-close")(freshSnap(), freshSnap())).toBe(false);
  });
});

describe("pane lessons (live-state checks)", () => {
  const paneTab = (panes: number, zoomed = false) =>
    snap([
      {
        id: "w1",
        label: "playground",
        number: 1,
        focused: true,
        tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true, panes, zoomed }],
      },
    ]);

  it("split-v needs a new pane vs baseline", () => {
    expect(statePass("split-v")(paneTab(2), paneTab(1))).toBe(true);
    expect(statePass("split-v")(paneTab(2), paneTab(2))).toBe(false);
  });

  it("split-h needs a new pane vs baseline AND 3+ total", () => {
    expect(statePass("split-h")(paneTab(3), paneTab(2))).toBe(true);
    expect(statePass("split-h")(paneTab(3), paneTab(3))).toBe(false);
    expect(statePass("split-h")(paneTab(2), paneTab(1))).toBe(false); // grew but not 3 yet
  });

  it("pane-focus needs the focused pane to change vs baseline", () => {
    const base = snap([{ id: "w1", label: "p", number: 1, focused: true, tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true, panes: 2 }] }], "w1:t1:p1");
    const moved = snap([{ id: "w1", label: "p", number: 1, focused: true, tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true, panes: 2 }] }], "w1:t1:p2");
    expect(statePass("pane-focus")(moved, base)).toBe(true);
    expect(statePass("pane-focus")(base, base)).toBe(false);
    expect(statePass("pane-focus")(moved, null)).toBe(false); // no baseline yet
  });

  it("zoom needs a zoomed layout", () => {
    expect(statePass("zoom")(paneTab(2, true), null)).toBe(true);
    expect(statePass("zoom")(paneTab(2, false), null)).toBe(false);
  });

  it("pane-close passes when back to one pane", () => {
    expect(statePass("pane-close")(paneTab(1), null)).toBe(true);
    expect(statePass("pane-close")(paneTab(3), null)).toBe(false);
  });
});

describe("workspace lessons (live-state checks)", () => {
  const twoWs = (focusNum: 1 | 2) =>
    snap([
      {
        id: "w1",
        label: "playground",
        number: 1,
        focused: focusNum === 1,
        tabs: [{ id: "w1:t1", label: "1", number: 1, focused: focusNum === 1 }],
      },
      {
        id: "w2",
        label: "workspace-2",
        number: 2,
        focused: focusNum === 2,
        tabs: [{ id: "w2:t1", label: "1", number: 1, focused: focusNum === 2 }],
      },
    ]);

  it("ws-new needs a new workspace vs baseline", () => {
    expect(statePass("ws-new")(twoWs(2), freshSnap())).toBe(true);
    expect(statePass("ws-new")(twoWs(2), twoWs(1))).toBe(false);
    expect(statePass("ws-new")(freshSnap(), freshSnap())).toBe(false);
  });

  it("ws-picker needs workspace 1 focused with 2+ present", () => {
    expect(statePass("ws-picker")(twoWs(1), null)).toBe(true);
    expect(statePass("ws-picker")(twoWs(2), null)).toBe(false);
    expect(statePass("ws-picker")(freshSnap(), null)).toBe(false);
  });

  it("ws-rename needs a label that did not exist at baseline", () => {
    const base = twoWs(1);
    const renamed = snap([
      { id: "w1", label: "ranch", number: 1, focused: true, tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true }] },
      { id: "w2", label: "workspace-2", number: 2, tabs: [{ id: "w2:t1", label: "1", number: 1 }] },
    ]);
    expect(statePass("ws-rename")(renamed, base)).toBe(true);
    expect(statePass("ws-rename")(base, base)).toBe(false);
  });

  it("ws-close passes when the workspace count dropped vs baseline", () => {
    expect(statePass("ws-close")(freshSnap(), twoWs(1))).toBe(true);
    expect(statePass("ws-close")(twoWs(1), twoWs(1))).toBe(false);
    expect(statePass("ws-close")(freshSnap(), freshSnap())).toBe(false);
  });
});

describe("lesson setups stage the right starting state", () => {
  const setupOf = (id: string) => lesson(id).setup ?? {};

  it("pane shortcuts start with multiple panes open", () => {
    for (const id of ["pane-focus", "pane-cycle", "pane-rename", "zoom", "resize"]) {
      expect(setupOf(id).panes ?? 0, id).toBeGreaterThanOrEqual(2);
    }
    expect(setupOf("pane-close").panes ?? 0).toBeGreaterThanOrEqual(3);
  });

  it("zoom and resize start unzoomed so the shortcut has visible effect", () => {
    expect(setupOf("zoom").unzoom).toBe(true);
    expect(setupOf("resize").unzoom).toBe(true);
  });

  it("split lessons start from the pane count the task describes", () => {
    expect(setupOf("split-v").panes).toBe(1);
    expect(setupOf("split-h").panes).toBe(2);
  });

  it("tab navigation lessons start with two tabs and the right focus", () => {
    expect(setupOf("tab-new").tabs).toBe(1);
    expect(setupOf("tab-prev")).toMatchObject({ tabs: 2, focusTab: 2 });
    expect(setupOf("tab-next")).toMatchObject({ tabs: 2, focusTab: 1 });
    expect(setupOf("tab-rename").tabs).toBe(2);
    expect(setupOf("tab-close").tabs).toBe(2);
  });

  it("workspace lessons start with the workspace count they need", () => {
    expect(setupOf("ws-new").workspaces).toBe(1);
    expect(setupOf("ws-picker")).toMatchObject({ workspaces: 2, focusWorkspace: 2 });
    expect(setupOf("ws-close")).toMatchObject({ workspaces: 2, focusWorkspace: 2 });
  });

  it("advanced combos start clean so the chain builds the state itself", () => {
    expect(setupOf("adv-combo")).toMatchObject({ panes: 1, unzoom: true });
    expect(setupOf("adv-chain")).toMatchObject({ panes: 1, unzoom: true });
    expect(setupOf("adv-tabs").tabs).toBe(1);
    expect(setupOf("adv-flow").workspaces).toBe(1);
  });

  it("every state-checked lesson has a setup or a baseline-relative check", () => {
    // Lessons verified against live state must either stage their start
    // state or compare against the lesson baseline — so sidebar jumps from
    // any state never leave an exercise pre-solved or unsolvable.
    const baselineRelative = new Set(["ws-rename", "adv-flow", "pane-focus", "adv-tabs"]);
    for (const l of LESSONS) {
      if (l.check.type !== "state") continue;
      expect(!!l.setup || baselineRelative.has(l.id), l.id).toBe(true);
    }
  });
});

describe("advanced lessons (chained-shortcut checks)", () => {
  it("adv-combo needs 3+ panes AND zoom, not either alone", () => {
    const both = snap([{ id: "w1", label: "p", number: 1, focused: true, tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true, panes: 3, zoomed: true }] }]);
    const panesOnly = snap([{ id: "w1", label: "p", number: 1, focused: true, tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true, panes: 3 }] }]);
    const zoomOnly = snap([{ id: "w1", label: "p", number: 1, focused: true, tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true, panes: 2, zoomed: true }] }]);
    expect(statePass("adv-combo")(both, null)).toBe(true);
    expect(statePass("adv-combo")(panesOnly, null)).toBe(false);
    expect(statePass("adv-combo")(zoomOnly, null)).toBe(false);
  });

  it("adv-tabs needs +2 tabs vs baseline AND tab 1 focused", () => {
    const base = freshSnap(); // 1 tab
    const done = snap([
      {
        id: "w1",
        label: "playground",
        number: 1,
        focused: true,
        tabs: [
          { id: "w1:t1", label: "1", number: 1, focused: true },
          { id: "w1:t2", label: "2", number: 2 },
          { id: "w1:t3", label: "3", number: 3 },
        ],
      },
    ]);
    const wrongFocus = snap([
      {
        id: "w1",
        label: "playground",
        number: 1,
        focused: true,
        tabs: [
          { id: "w1:t1", label: "1", number: 1 },
          { id: "w1:t2", label: "2", number: 2 },
          { id: "w1:t3", label: "3", number: 3, focused: true },
        ],
      },
    ]);
    const onlyOneNew = snap([
      {
        id: "w1",
        label: "playground",
        number: 1,
        focused: true,
        tabs: [
          { id: "w1:t1", label: "1", number: 1, focused: true },
          { id: "w1:t2", label: "2", number: 2 },
        ],
      },
    ]);
    expect(statePass("adv-tabs")(done, base)).toBe(true);
    expect(statePass("adv-tabs")(wrongFocus, base)).toBe(false);
    expect(statePass("adv-tabs")(onlyOneNew, base)).toBe(false);
  });

  it("adv-flow needs focus in a NEW workspace with a split", () => {
    const base = freshSnap();
    const done = snap([
      { id: "w1", label: "playground", number: 1, tabs: [{ id: "w1:t1", label: "1", number: 1 }] },
      { id: "w9", label: "workspace-2", number: 2, focused: true, tabs: [{ id: "w9:t1", label: "1", number: 1, focused: true, panes: 2 }] },
    ]);
    const oldWsSplit = snap([
      { id: "w1", label: "playground", number: 1, focused: true, tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true, panes: 2 }] },
    ]);
    const newWsNoSplit = snap([
      { id: "w1", label: "playground", number: 1, tabs: [{ id: "w1:t1", label: "1", number: 1 }] },
      { id: "w9", label: "workspace-2", number: 2, focused: true, tabs: [{ id: "w9:t1", label: "1", number: 1, focused: true, panes: 1 }] },
    ]);
    expect(statePass("adv-flow")(done, base)).toBe(true);
    expect(statePass("adv-flow")(oldWsSplit, base)).toBe(false);
    expect(statePass("adv-flow")(newWsNoSplit, base)).toBe(false);
    expect(statePass("adv-flow")(done, null)).toBe(false);
  });

  it("adv-chain is the ordered five-chord riff", () => {
    const l = lesson("adv-chain");
    if (l.check.type !== "keychain") throw new Error("adv-chain must be keychain");
    expect(l.check.chain).toEqual([PFX + "v", PFX + "\t", PFX + "z", PFX + "z", PFX + "x"]);
  });
});

describe("agent lessons", () => {
  const readyAgents = [
    {
      name: "codex-demo",
      agent: "codex",
      agent_status: "idle" as const,
      pane_id: "p2",
      interactive_ready: true,
    },
    {
      name: "claude-demo",
      agent: "claude",
      agent_status: "idle" as const,
      pane_id: "p3",
      interactive_ready: true,
    },
  ];

  it("stages both credential-free providers in three panes", () => {
    for (const id of [
      "agent-roster",
      "agent-prompt",
      "agent-blocked",
      "agent-unblock",
      "agent-inspect",
    ]) {
      expect(lesson(id).setup).toMatchObject({ panes: 3, unzoom: true });
    }
    expect(lesson("agent-blocked").setup?.agentLab).toBe("ready");
    expect(lesson("agent-unblock").setup?.agentLab).toBe("claude-blocked");
  });

  it("requires Codex to complete a lifecycle transition after the lesson baseline", () => {
    const baseline = readyAgents.map((agent) =>
      agent.name === "codex-demo" ? { ...agent, state_change_seq: 2 } : agent
    );
    const completed = readyAgents.map((agent) =>
      agent.name === "codex-demo" ? { ...agent, state_change_seq: 4 } : agent
    );
    expect(agentPass("agent-prompt")(baseline, baseline)).toBe(false);
    expect(agentPass("agent-prompt")(completed, baseline)).toBe(true);
    expect(agentPass("agent-prompt")(completed, null)).toBe(false);
  });

  it("requires a real blocked Claude agent", () => {
    expect(agentPass("agent-blocked")(readyAgents, null)).toBe(false);
    expect(
      agentPass("agent-blocked")(
        readyAgents.map((agent) =>
          agent.name === "claude-demo" ? { ...agent, agent_status: "blocked" as const } : agent
        ),
        null
      )
    ).toBe(true);
  });

  it("requires the blocked agent to return idle or done", () => {
    const blocked = readyAgents.map((agent) =>
      agent.name === "claude-demo" ? { ...agent, agent_status: "blocked" as const } : agent
    );
    expect(agentPass("agent-unblock")(blocked, null)).toBe(false);
    expect(agentPass("agent-unblock")(readyAgents, blocked)).toBe(true);
  });

  it("teaches ordered structured inspection followed by transcript reading", () => {
    const l = lesson("agent-inspect");
    if (l.check.type !== "inputchain") throw new Error("agent-inspect must be inputchain");
    expect(
      matchesChain(
        "agent get codex-demo\rnoise agent read codex-demo --source recent-unwrapped --lines 20 --format text\r",
        l.check.chain
      )
    ).toBe(true);
    expect(matchesChain("agent read codex-demo\ragent get codex-demo\r", l.check.chain)).toBe(false);
    expect(l.check.chain.every((command) => command.endsWith("\r"))).toBe(true);
  });
});

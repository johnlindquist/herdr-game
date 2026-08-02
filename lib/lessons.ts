// The learn-herdr curriculum. Covers every default herdr keybinding & feature.
// Each exercise is verified either against LIVE herdr state (`herdr api snapshot`
// polled from inside the sandbox), against the raw key sequence the player sent
// to the real PTY, or by detecting the detach-driven disconnect.

export type HerdrWorkspace = {
  workspace_id: string;
  label: string;
  number: number;
  tab_count: number;
  pane_count: number;
  focused: boolean;
};

export type HerdrTab = {
  tab_id: string;
  workspace_id: string;
  label: string;
  number: number;
  pane_count: number;
  focused: boolean;
};

export type HerdrPane = {
  pane_id: string;
  tab_id: string;
  workspace_id: string;
  focused: boolean;
};

export type HerdrLayout = {
  tab_id: string;
  workspace_id: string;
  zoomed: boolean;
  panes: { pane_id: string; focused: boolean }[];
  splits: unknown[];
};

export type HerdrAgent = {
  name?: string;
  agent?: string;
  agent_status: "idle" | "working" | "blocked" | "done" | "unknown";
  pane_id: string;
  interactive_ready?: boolean;
  launch_pending?: boolean;
  state_change_seq?: number;
};

export type HerdrSnapshot = {
  focused_pane_id?: string;
  focused_tab_id?: string;
  focused_workspace_id?: string;
  workspaces: HerdrWorkspace[];
  tabs: HerdrTab[];
  panes: HerdrPane[];
  layouts: HerdrLayout[];
  version?: string;
};

export function focusedWorkspace(s: HerdrSnapshot): HerdrWorkspace | undefined {
  return s.workspaces?.find((w) => w.workspace_id === s.focused_workspace_id) ?? s.workspaces?.find((w) => w.focused);
}

export function focusedTab(s: HerdrSnapshot): HerdrTab | undefined {
  return s.tabs?.find((t) => t.tab_id === s.focused_tab_id) ?? s.tabs?.find((t) => t.focused);
}

const PFX = "\x02"; // ctrl+b

export type LessonCheck =
  | { type: "auto" }
  | { type: "keyseq"; seqs: string[] }
  /** Every sequence must appear in the input buffer, in order. */
  | { type: "keychain"; chain: string[] }
  /** General terminal commands that must appear in order. */
  | { type: "inputchain"; chain: string[] }
  | { type: "state"; pass: (snap: HerdrSnapshot, baseline: HerdrSnapshot | null) => boolean }
  | {
      type: "agent";
      pass: (agents: HerdrAgent[], baseline: HerdrAgent[] | null) => boolean;
    }
  | { type: "disconnect" };

/** True when every seq of `chain` appears in `buf` in order. */
export function matchesChain(buf: string, chain: string[]): boolean {
  let pos = 0;
  for (const seq of chain) {
    const i = buf.indexOf(seq, pos);
    if (i === -1) return false;
    pos = i + seq.length;
  }
  return true;
}

/**
 * Declarative starting state for a lesson. The game reconciles the live
 * herdr session to this shape (via the herdr CLI) before the exercise
 * starts, so every scenario begins in a state that fits its shortcut —
 * e.g. Zoom and Resize always start with multiple panes open.
 */
export type LessonSetup = {
  /** Pane count in the focused tab. */
  panes?: number;
  /** Tab count in the focused workspace. */
  tabs?: number;
  /** Total workspace count. */
  workspaces?: number;
  /** Tab number to focus after counts are ensured. */
  focusTab?: number;
  /** Workspace number to focus after counts are ensured. */
  focusWorkspace?: number;
  /** Ensure the focused tab is not zoomed. */
  unzoom?: boolean;
  /** Prepare the deterministic Claude/Codex practice agents. */
  agentLab?: "ready" | "claude-blocked";
};

export type Lesson = {
  id: string;
  chapter: string;
  title: string;
  /** Short flavor/context text. */
  story: string;
  /** The concrete thing to do. */
  task: string;
  /** Key chips rendered in the UI. */
  keys: string[];
  hint?: string;
  /** Starting state the game stages before this exercise. */
  setup?: LessonSetup;
  check: LessonCheck;
  xp: number;
};

export const LESSONS: Lesson[] = [
  // ───────────────────────── Chapter 1 · First Contact ─────────────────────
  {
    id: "welcome",
    chapter: "First Contact",
    title: "Meet the herd",
    story:
      "This is REAL herdr — a terminal workspace manager for AI coding agents — running live in a private playground just for you. The sidebar on the left tracks workspaces and agents; the big area is your terminal pane.",
    task: "Click the terminal so it has focus, then type  ls  and press Enter to prove you're alive in the playground.",
    keys: ["ls", "Enter"],
    hint: "Click anywhere inside the terminal first — your keystrokes go straight to herdr.",
    check: { type: "keyseq", seqs: ["ls\r"] },
    xp: 10,
  },
  {
    id: "prefix",
    chapter: "First Contact",
    title: "The prefix key",
    story:
      "Almost every herdr shortcut starts with the prefix: Ctrl+B (same muscle memory as tmux). Press it and herdr waits for your next key.",
    task: "Press Ctrl+B, watch the prefix indicator appear, then press Esc to cancel.",
    keys: ["Ctrl+B", "Esc"],
    hint: "Ctrl+B means hold Control and tap B. Nothing bad can happen — Esc always backs out.",
    check: { type: "keyseq", seqs: [PFX] },
    xp: 10,
  },
  {
    id: "help",
    chapter: "First Contact",
    title: "The cheat sheet",
    story: "Forget a binding? herdr ships a built-in help overlay listing every shortcut.",
    task: "Open the help overlay with Ctrl+B then ?, look around, then close it with Esc.",
    keys: ["Ctrl+B", "?", "Esc"],
    hint: "That's Ctrl+B, release, then Shift+/ to get '?'.",
    check: { type: "keyseq", seqs: [PFX + "?"] },
    xp: 15,
  },

  // ───────────────────────── Chapter 2 · Tabs ──────────────────────────────
  {
    id: "tab-new",
    chapter: "Tabs",
    title: "A second tab",
    story:
      "Tabs are extra terminal surfaces inside a workspace. herdr asks for a name when you create one (configurable).",
    task: "Create a new tab: Ctrl+B then C. When the name prompt appears, type a name (or leave it) and press Enter.",
    keys: ["Ctrl+B", "C", "Enter"],
    hint: "If a name prompt appears, Enter accepts it. The tab row appears above the pane.",
    setup: { tabs: 1, panes: 1, unzoom: true },
    check: {
      type: "state",
      pass: (s, base) => {
        const now = focusedWorkspace(s)?.tab_count ?? 1;
        const before = base ? (focusedWorkspace(base)?.tab_count ?? 1) : 1;
        return now > before;
      },
    },
    xp: 20,
  },
  {
    id: "tab-prev",
    chapter: "Tabs",
    title: "Hop back",
    story: "Ctrl+B P goes to the previous tab, Ctrl+B 1..9 jumps straight to a tab by number.",
    task: "Jump back to tab 1 with Ctrl+B then P (or Ctrl+B then 1).",
    keys: ["Ctrl+B", "P"],
    hint: "Watch the tab row highlight move.",
    setup: { tabs: 2, focusTab: 2 },
    check: {
      type: "state",
      pass: (s) => {
        const ws = focusedWorkspace(s);
        const t = focusedTab(s);
        return !!ws && !!t && ws.tab_count >= 2 && t.number === 1;
      },
    },
    xp: 15,
  },
  {
    id: "tab-next",
    chapter: "Tabs",
    title: "And forward",
    story: "Ctrl+B N cycles to the next tab.",
    task: "Go forward to tab 2 with Ctrl+B then N.",
    keys: ["Ctrl+B", "N"],
    setup: { tabs: 2, focusTab: 1 },
    check: {
      type: "state",
      pass: (s) => (focusedTab(s)?.number ?? 1) === 2,
    },
    xp: 15,
  },
  {
    id: "tab-rename",
    chapter: "Tabs",
    title: "Name your tab",
    story: "Named tabs keep multi-agent sessions legible.",
    task: "Rename the current tab: Ctrl+B then Shift+T, type a name like  herd , press Enter.",
    keys: ["Ctrl+B", "Shift+T", "herd", "Enter"],
    hint: "Shift+T is a capital T. Type the new name in the prompt and confirm with Enter.",
    setup: { tabs: 2, focusTab: 2 },
    check: {
      type: "state",
      pass: (s, base) => {
        const before = new Set((base?.tabs ?? []).map((t) => `${t.tab_id}:${t.label}`));
        return s.tabs.some((t) => !before.has(`${t.tab_id}:${t.label}`));
      },
    },
    xp: 20,
  },
  {
    id: "tab-close",
    chapter: "Tabs",
    title: "Close it down",
    story: "Done with a tab? Ctrl+B Shift+X closes it.",
    task: "Close the current tab with Ctrl+B then Shift+X (confirm if asked).",
    keys: ["Ctrl+B", "Shift+X"],
    hint: "If a confirmation appears, press Enter or Y.",
    setup: { tabs: 2, focusTab: 2 },
    check: {
      type: "state",
      pass: (s, base) => {
        const now = focusedWorkspace(s)?.tab_count ?? 1;
        const before = base ? (focusedWorkspace(base)?.tab_count ?? 1) : 1;
        return now < before;
      },
    },
    xp: 15,
  },

  // ───────────────────────── Chapter 3 · Panes ─────────────────────────────
  {
    id: "split-v",
    chapter: "Panes",
    title: "Split vertical",
    story: "Splits carve a tab into panes — one shell (or agent) each. Ctrl+B V splits side-by-side.",
    task: "Split the pane vertically: Ctrl+B then V.",
    keys: ["Ctrl+B", "V"],
    setup: { panes: 1, unzoom: true },
    check: {
      type: "state",
      pass: (s, base) => {
        const now = focusedTab(s)?.pane_count ?? 1;
        const before = base ? (focusedTab(base)?.pane_count ?? 1) : 1;
        return now > before;
      },
    },
    xp: 20,
  },
  {
    id: "split-h",
    chapter: "Panes",
    title: "Split horizontal",
    story: "Ctrl+B - (minus) stacks a new pane below.",
    task: "Split horizontally: Ctrl+B then - (the minus key). You should now have 3 panes.",
    keys: ["Ctrl+B", "-"],
    setup: { panes: 2, unzoom: true },
    check: {
      type: "state",
      pass: (s, base) => {
        const now = focusedTab(s)?.pane_count ?? 1;
        const before = base ? (focusedTab(base)?.pane_count ?? 1) : 1;
        return now > before && now >= 3;
      },
    },
    xp: 20,
  },
  {
    id: "pane-focus",
    chapter: "Panes",
    title: "Move like vim",
    story: "Focus moves with vim motions: Ctrl+B H/J/K/L for left/down/up/right.",
    task: "Move focus to a different pane with Ctrl+B then H, J, K or L.",
    keys: ["Ctrl+B", "H/J/K/L"],
    hint: "The focused pane gets the accent border.",
    setup: { panes: 2, unzoom: true },
    check: {
      type: "state",
      pass: (s, base) =>
        !!base?.focused_pane_id && !!s.focused_pane_id && s.focused_pane_id !== base.focused_pane_id,
    },
    xp: 20,
  },
  {
    id: "pane-cycle",
    chapter: "Panes",
    title: "Cycle through",
    story: "Ctrl+B Tab cycles to the next pane, Ctrl+B Shift+Tab goes back.",
    task: "Cycle panes with Ctrl+B then Tab.",
    keys: ["Ctrl+B", "Tab"],
    setup: { panes: 3, unzoom: true },
    check: { type: "keyseq", seqs: [PFX + "\t"] },
    xp: 15,
  },
  {
    id: "pane-rename",
    chapter: "Panes",
    title: "Label a pane",
    story: "Panes can be named too — labels show in split borders and the sidebar.",
    task: "Rename the focused pane: Ctrl+B then Shift+P, type a name, press Enter.",
    keys: ["Ctrl+B", "Shift+P", "Enter"],
    setup: { panes: 2, unzoom: true },
    check: { type: "keyseq", seqs: [PFX + "P"] },
    xp: 15,
  },
  {
    id: "zoom",
    chapter: "Panes",
    title: "Zoom!",
    story: "Ctrl+B Z makes the focused pane fill the whole tab. Same key toggles back.",
    task: "Zoom the focused pane with Ctrl+B then Z.",
    keys: ["Ctrl+B", "Z"],
    setup: { panes: 2, unzoom: true },
    check: {
      type: "state",
      pass: (s) => s.layouts?.some((l) => l.zoomed === true) ?? false,
    },
    xp: 20,
  },
  {
    id: "resize",
    chapter: "Panes",
    title: "Resize mode",
    story: "Ctrl+B R enters resize mode — arrows/HJKL resize the focused pane, Esc exits.",
    task: "Enter resize mode with Ctrl+B then R, nudge the split with the arrow keys, then press Esc.",
    keys: ["Ctrl+B", "R", "arrows", "Esc"],
    setup: { panes: 2, unzoom: true },
    check: { type: "keyseq", seqs: [PFX + "r"] },
    xp: 15,
  },
  {
    id: "pane-close",
    chapter: "Panes",
    title: "Tidy up",
    story: "Ctrl+B X closes the focused pane.",
    task: "Close panes with Ctrl+B then X until only one pane remains.",
    keys: ["Ctrl+B", "X"],
    hint: "Repeat Ctrl+B X for each extra pane. Confirm with Enter/Y if prompted.",
    setup: { panes: 3, unzoom: true },
    check: {
      type: "state",
      pass: (s) => (focusedTab(s)?.pane_count ?? 2) === 1,
    },
    xp: 20,
  },

  // ───────────────────────── Chapter 4 · Workspaces ────────────────────────
  {
    id: "ws-new",
    chapter: "Workspaces",
    title: "A new workspace",
    story:
      "Workspaces are herdr's top level — typically one per project or per agent task. Ctrl+B Shift+N creates one.",
    task: "Create a workspace: Ctrl+B then Shift+N.",
    keys: ["Ctrl+B", "Shift+N"],
    setup: { workspaces: 1 },
    check: {
      type: "state",
      pass: (s, base) => (s.workspaces?.length ?? 1) > (base?.workspaces?.length ?? 1),
    },
    xp: 25,
  },
  {
    id: "ws-picker",
    chapter: "Workspaces",
    title: "The picker",
    story: "Ctrl+B W opens the workspace picker — fuzzy-jump anywhere.",
    task: "Open the picker with Ctrl+B then W and switch to workspace 1 (arrows or type, then Enter).",
    keys: ["Ctrl+B", "W", "Enter"],
    setup: { workspaces: 2, focusWorkspace: 2 },
    check: {
      type: "state",
      pass: (s) => (focusedWorkspace(s)?.number ?? 0) === 1 && (s.workspaces?.length ?? 0) >= 2,
    },
    xp: 20,
  },
  {
    id: "ws-rename",
    chapter: "Workspaces",
    title: "Brand the ranch",
    story: "Ctrl+B Shift+W renames the current workspace.",
    task: "Rename this workspace: Ctrl+B then Shift+W, type  ranch , press Enter.",
    keys: ["Ctrl+B", "Shift+W", "ranch", "Enter"],
    check: {
      type: "state",
      pass: (s, base) => {
        const before = new Set((base?.workspaces ?? []).map((w) => w.label));
        return (s.workspaces ?? []).some((w) => !before.has(w.label));
      },
    },
    xp: 20,
  },
  {
    id: "goto",
    chapter: "Workspaces",
    title: "Navigate mode",
    story:
      "Ctrl+B G opens navigate (goto) mode: move across workspaces with ↑/↓ and panes with H/J/K/L, Enter to land, Esc to cancel.",
    task: "Open navigate mode with Ctrl+B then G, move around, then press Enter or Esc.",
    keys: ["Ctrl+B", "G"],
    check: { type: "keyseq", seqs: [PFX + "g"] },
    xp: 15,
  },
  {
    id: "ws-close",
    chapter: "Workspaces",
    title: "Close a workspace",
    story: "Ctrl+B Shift+D closes the current workspace (with a confirmation).",
    task: "Close this workspace: Ctrl+B then Shift+D, and confirm with Enter or Y.",
    keys: ["Ctrl+B", "Shift+D", "Enter"],
    setup: { workspaces: 2, focusWorkspace: 2 },
    check: {
      type: "state",
      pass: (s, base) => (s.workspaces?.length ?? 1) < (base?.workspaces?.length ?? 1),
    },
    xp: 25,
  },

  // ───────────────────────── Chapter 5 · Power Tools ───────────────────────
  {
    id: "sidebar",
    chapter: "Power Tools",
    title: "Sidebar toggle",
    story: "Ctrl+B B collapses the sidebar to a slim status rail — more room for terminals.",
    task: "Toggle the sidebar with Ctrl+B then B (press it twice to bring it back).",
    keys: ["Ctrl+B", "B"],
    check: { type: "keyseq", seqs: [PFX + "b"] },
    xp: 15,
  },
  {
    id: "settings",
    chapter: "Power Tools",
    title: "Settings & scrollback",
    story:
      "Ctrl+B S opens the settings panel (themes!). Related: Ctrl+B E dumps pane scrollback into an editor, and Ctrl+B O jumps to the latest notification.",
    task: "Open settings with Ctrl+B then S, peek at the themes, then Esc to close.",
    keys: ["Ctrl+B", "S", "Esc"],
    check: { type: "keyseq", seqs: [PFX + "s", PFX + "e"] },
    xp: 15,
  },
  {
    id: "cli",
    chapter: "Power Tools",
    title: "The socket API",
    story:
      "herdr is agent-operable: every pane, tab and agent is scriptable over a socket API. Agents drive herdr with commands like `herdr agent prompt` and `herdr pane run`.",
    task: "In the terminal pane, type  herdr pane list  and press Enter to see live pane state as JSON.",
    keys: ["herdr pane list", "Enter"],
    hint: "Also try: herdr api snapshot, herdr agent list, herdr workspace list.",
    check: { type: "keyseq", seqs: ["pane list\r", "agent list\r", "api snapshot\r", "workspace list\r"] },
    xp: 25,
  },
  // ───────────────────────── Chapter 6 · Advanced ──────────────────────────
  {
    id: "adv-combo",
    chapter: "Advanced",
    title: "Combo: split → split → zoom",
    story:
      "Time to chain shortcuts. Real herdr sessions are built in bursts: carve the layout, then zoom into the pane that matters.",
    task: "Chain it: Ctrl+B V (split), Ctrl+B - (split again), then Ctrl+B Z (zoom). End zoomed with at least 3 panes in the tab.",
    keys: ["Ctrl+B V", "Ctrl+B -", "Ctrl+B Z"],
    hint: "Three separate prefix chords, back to back. The check watches live herdr state: 3+ panes AND zoomed.",
    setup: { panes: 1, unzoom: true },
    check: {
      type: "state",
      pass: (s) =>
        (focusedTab(s)?.pane_count ?? 1) >= 3 && (s.layouts?.some((l) => l.zoomed === true) ?? false),
    },
    xp: 35,
  },
  {
    id: "adv-tabs",
    chapter: "Advanced",
    title: "Combo: tab factory",
    story:
      "Agents multiply fast — so do their tabs. Spin up surfaces quickly, then snap back to base with a numbered jump.",
    task: "Create TWO new tabs (Ctrl+B C, Enter — twice), then jump straight to tab 1 with Ctrl+B 1.",
    keys: ["Ctrl+B C", "Enter", "Ctrl+B C", "Enter", "Ctrl+B 1"],
    hint: "The check needs 2 more tabs than you started this lesson with, and tab 1 focused.",
    setup: { tabs: 1, panes: 1, unzoom: true },
    check: {
      type: "state",
      pass: (s, base) => {
        const ws = focusedWorkspace(s);
        if (!ws) return false;
        const baseWs = base ? focusedWorkspace(base) : undefined;
        const baseCount = baseWs?.tab_count ?? 1;
        return ws.tab_count >= baseCount + 2 && (focusedTab(s)?.number ?? 0) === 1;
      },
    },
    xp: 35,
  },
  {
    id: "adv-chain",
    chapter: "Advanced",
    title: "The five-chord riff",
    story:
      "Muscle memory unlock: this one only passes if you hit five prefix chords IN ORDER — split, cycle, zoom in, zoom out, close.",
    task: "In order: Ctrl+B V → Ctrl+B Tab → Ctrl+B Z → Ctrl+B Z → Ctrl+B X.",
    keys: ["Ctrl+B V", "Ctrl+B Tab", "Ctrl+B Z", "Ctrl+B Z", "Ctrl+B X"],
    hint: "Order matters — the check reads your actual keystrokes. If you fumble, just play the whole riff again.",
    setup: { panes: 1, unzoom: true },
    check: {
      type: "keychain",
      chain: [PFX + "v", PFX + "\t", PFX + "z", PFX + "z", PFX + "x"],
    },
    xp: 40,
  },
  {
    id: "adv-flow",
    chapter: "Advanced",
    title: "Boss level: fresh camp",
    story:
      "The full herdr flow in one run: raise a new workspace, and carve it into a split layout — a fresh camp for a new agent herd.",
    task: "Create a new workspace (Ctrl+B Shift+N), then split it (Ctrl+B V). End focused in a NEW workspace whose tab has 2+ panes.",
    keys: ["Ctrl+B Shift+N", "Ctrl+B V"],
    hint: "Both steps happen in the new workspace — herdr focuses it automatically after Shift+N.",
    setup: { workspaces: 1 },
    check: {
      type: "state",
      pass: (s, base) => {
        if (!base?.focused_workspace_id || !s.focused_workspace_id) return false;
        const isNew = !(base.workspaces ?? []).some(
          (w) => w.workspace_id === s.focused_workspace_id
        );
        return isNew && (focusedTab(s)?.pane_count ?? 1) >= 2;
      },
    },
    xp: 50,
  },

  // ───────────────────────── Chapter 7 · Agents ────────────────────────────
  {
    id: "agent-roster",
    chapter: "Agents",
    title: "Meet the practice agents",
    story:
      "Two credential-free practice agents are running in real herdr panes: codex-demo and claude-demo. They behave deterministically, so you can learn the control loop without an account or usage charges.",
    task: "List every recognized agent: type  herdr agent list  and press Enter. Find each agent's name, kind, pane, readiness, and status in the JSON.",
    keys: ["herdr agent list", "Enter"],
    hint:
      "Herdr normally launches one in a clean pane with: herdr agent start reviewer --kind codex --pane <pane-id>. The practice agents are pre-started so this lesson needs no dynamic pane id.",
    setup: { panes: 3, unzoom: true, agentLab: "ready" },
    check: { type: "keyseq", seqs: ["agent list\r"] },
    xp: 25,
  },
  {
    id: "agent-prompt",
    chapter: "Agents",
    title: "Delegate and wait",
    story:
      "herdr agent prompt submits work atomically. --wait observes a real working-to-idle lifecycle transition instead of guessing from a timer.",
    task:
      "Run: herdr agent prompt codex-demo \"inspect hello.txt\" --wait --until idle --until done --timeout 10000",
    keys: ["herdr agent prompt", "--wait", "--until idle/done"],
    hint: "The response is deterministic, but the pane targeting, prompt delivery, lifecycle report, and wait are all real herdr behavior.",
    setup: { panes: 3, unzoom: true, agentLab: "ready" },
    check: {
      type: "agent",
      pass: (agents, baseline) => {
        const before = baseline?.find((agent) => agent.name === "codex-demo");
        const now = agents.find((agent) => agent.name === "codex-demo");
        return !!(
          before &&
          now &&
          (now.state_change_seq ?? 0) > (before.state_change_seq ?? 0) &&
          (now.agent_status === "idle" || now.agent_status === "done")
        );
      },
    },
    xp: 35,
  },
  {
    id: "agent-blocked",
    chapter: "Agents",
    title: "Catch a blocked agent",
    story:
      "Agents sometimes pause for permission. Herdr exposes that as blocked, so automation can react instead of hanging forever.",
    task:
      "Trigger the practice permission gate: herdr agent prompt claude-demo \"/block\" --wait --until blocked --timeout 10000",
    keys: ["herdr agent prompt", "--until blocked"],
    hint: "When the command returns, agent_status should be blocked and the Claude pane will show its permission question.",
    setup: { panes: 3, unzoom: true, agentLab: "ready" },
    check: {
      type: "agent",
      pass: (agents) =>
        agents.some((agent) => agent.name === "claude-demo" && agent.agent_status === "blocked"),
    },
    xp: 35,
  },
  {
    id: "agent-unblock",
    chapter: "Agents",
    title: "Answer with logical keys",
    story:
      "Use agent send-keys for interface actions such as Enter or Esc. Logical keys are safer and clearer than injecting raw control bytes.",
    task:
      "Approve the blocked prompt with  herdr agent send-keys claude-demo enter , then run  herdr agent wait claude-demo --until idle --until done --timeout 10000 .",
    keys: ["agent send-keys", "enter", "agent wait"],
    hint: "The lesson starts with claude-demo already blocked, even when you jump here from the sidebar.",
    setup: { panes: 3, unzoom: true, agentLab: "claude-blocked" },
    check: {
      type: "agent",
      pass: (agents) =>
        agents.some(
          (agent) =>
            agent.name === "claude-demo" &&
            (agent.agent_status === "idle" || agent.agent_status === "done")
        ),
    },
    xp: 35,
  },
  {
    id: "agent-inspect",
    chapter: "Agents",
    title: "Inspect the transcript",
    story:
      "Use get for structured identity and read for terminal evidence. This is the core diagnose-before-you-act loop for a remote herd.",
    task:
      "First run  herdr agent get codex-demo . Then run  herdr agent read codex-demo --source recent-unwrapped --lines 20 --format text .",
    keys: ["agent get", "agent read", "recent-unwrapped"],
    hint: "get returns structured agent metadata; read returns the pane text a human would inspect.",
    setup: { panes: 3, unzoom: true, agentLab: "ready" },
    check: {
      type: "inputchain",
      chain: [
        "agent get codex-demo\r",
        "agent read codex-demo --source recent-unwrapped --lines 20 --format text\r",
      ],
    },
    xp: 30,
  },

  // ───────────────────────── Chapter 8 · Graduation ────────────────────────
  {
    id: "detach",
    chapter: "Graduation",
    title: "Graduation: detach",
    story:
      "herdr sessions are persistent — Ctrl+B Q detaches your client while everything keeps running on the server. That's the whole trick behind remote, always-on agent herds.",
    task: "Detach with Ctrl+B then Q. Your session ends — and you graduate. 🐑",
    keys: ["Ctrl+B", "Q"],
    check: { type: "disconnect" },
    xp: 30,
  },
];

export const TOTAL_XP = LESSONS.reduce((a, l) => a + l.xp, 0);

export const CHAPTERS = [...new Set(LESSONS.map((l) => l.chapter))];

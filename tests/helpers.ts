import type {
  HerdrSnapshot,
  HerdrWorkspace,
  HerdrTab,
  HerdrLayout,
} from "@/lib/lessons";

export type WsSpec = {
  id: string;
  label: string;
  number: number;
  focused?: boolean;
  tabs: {
    id: string;
    label: string;
    number: number;
    focused?: boolean;
    panes?: number;
    zoomed?: boolean;
  }[];
};

/** Build a HerdrSnapshot from a compact spec. */
export function snap(spec: WsSpec[], focusedPaneId?: string): HerdrSnapshot {
  const workspaces: HerdrWorkspace[] = [];
  const tabs: HerdrTab[] = [];
  const layouts: HerdrLayout[] = [];
  const panes: HerdrSnapshot["panes"] = [];
  let focused_workspace_id: string | undefined;
  let focused_tab_id: string | undefined;
  let focused_pane_id: string | undefined = focusedPaneId;

  for (const w of spec) {
    const paneTotal = w.tabs.reduce((a, t) => a + (t.panes ?? 1), 0);
    workspaces.push({
      workspace_id: w.id,
      label: w.label,
      number: w.number,
      tab_count: w.tabs.length,
      pane_count: paneTotal,
      focused: !!w.focused,
    });
    if (w.focused) focused_workspace_id = w.id;
    for (const t of w.tabs) {
      const paneCount = t.panes ?? 1;
      tabs.push({
        tab_id: t.id,
        workspace_id: w.id,
        label: t.label,
        number: t.number,
        pane_count: paneCount,
        focused: !!t.focused,
      });
      if (w.focused && t.focused) focused_tab_id = t.id;
      const layoutPanes = Array.from({ length: paneCount }, (_, i) => {
        const pane_id = `${t.id}:p${i + 1}`;
        panes.push({
          pane_id,
          tab_id: t.id,
          workspace_id: w.id,
          focused: false,
        });
        return { pane_id, focused: i === 0 };
      });
      layouts.push({
        tab_id: t.id,
        workspace_id: w.id,
        zoomed: !!t.zoomed,
        panes: layoutPanes,
        splits: paneCount > 1 ? [{}] : [],
      });
      if (w.focused && t.focused && !focused_pane_id) {
        focused_pane_id = layoutPanes[0]?.pane_id;
      }
    }
  }

  return {
    focused_pane_id,
    focused_tab_id,
    focused_workspace_id,
    workspaces,
    tabs,
    panes,
    layouts,
    version: "0.7.5",
  };
}

/** One workspace, one tab, one pane — the state a fresh session starts in. */
export function freshSnap(): HerdrSnapshot {
  return snap([
    {
      id: "w1",
      label: "playground",
      number: 1,
      focused: true,
      tabs: [{ id: "w1:t1", label: "1", number: 1, focused: true, panes: 1 }],
    },
  ]);
}

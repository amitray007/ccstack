import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useWorkflows } from "../../hooks/useWorkflows";
import type { WorkflowListItem } from "../../lib/workflows-api";
import { rovingSkillPath } from "../../lib/skill-row-focus";
import { sourceGroupKey } from "../../lib/skills-api";
import { useSkillsKeyboard } from "../../hooks/useSkillsKeyboard";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { WorkflowDetailPanel } from "./WorkflowDetailPanel";
import { NewWorkflowModal } from "./NewWorkflowModal";
import { WorkflowRow } from "./WorkflowRow";

interface WorkflowSection { key: string; heading: string; items: WorkflowListItem[]; pluginOwned: boolean }
function workflowSourceLabel(item: WorkflowListItem) {
  if (item.source.kind === "personal") return "Personal";
  if (item.source.kind === "project") return item.source.label;
  return item.source.pluginName;
}
function sectionsFor(items: WorkflowListItem[]) {
  const groups = new Map<string, WorkflowSection>();
  for (const item of items) {
    const key = sourceGroupKey(item.source);
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, heading: workflowSourceLabel(item), items: [item], pluginOwned: item.isPluginWorkflow });
  }
  return [...groups.values()];
}

export function WorkflowsScreen({ onSelectionChange, panelCollapsed = false, onNavigate }: {
  onSelectionChange: (selected: boolean) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
}) {
  const workflows = useWorkflows();
  const [query, setQuery] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [newWorkflowOpen, setNewWorkflowOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const editorDirtyRef = useRef(false);
  const all = useMemo(() => workflows.data ?? [], [workflows.data]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((item) => item.invocationName.toLowerCase().includes(needle)
      || (item.meta.description ?? "").toLowerCase().includes(needle)
      || item.fileName.toLowerCase().includes(needle)
      || (item.diagnostic ?? "").toLowerCase().includes(needle));
  }, [all, query]);
  const sections = useMemo(() => sectionsFor(filtered), [filtered]);
  const rovingPath = rovingSkillPath(focusedPath, filtered.map((item) => item.surface.path));
  const selected = filtered.find((item) => item.surface.path === selectedPath) ?? null;
  const select = useCallback((path: string | null) => {
    if (editorDirtyRef.current && selectedPath !== null) {
      if (!window.confirm("You have unsaved changes. Switch anyway? (Esc inside the editor reverts them.)")) return;
      editorDirtyRef.current = false;
    }
    setSelectedPath((current) => current === path ? null : path);
  }, [selectedPath]);
  useEffect(() => onSelectionChange(selectedPath !== null), [onSelectionChange, selectedPath]);
  const focusAt = (index: number) => {
    const item = filtered[index]; if (!item) return;
    setFocusedPath(item.surface.path); rowRefs.current.get(item.surface.path)?.focus();
  };
  useSkillsKeyboard({
    onNext: (path) => { const index = filtered.findIndex((item) => item.surface.path === path); focusAt(index < 0 ? 0 : Math.min(index + 1, filtered.length - 1)); },
    onPrev: (path) => { const index = filtered.findIndex((item) => item.surface.path === path); focusAt(index < 0 ? 0 : Math.max(index - 1, 0)); },
    onOpen: (path) => { if (path) select(path); },
    onEscape: () => { if (selectedPath) { const path = selectedPath; select(null); requestAnimationFrame(() => rowRefs.current.get(path)?.focus()); } },
    onToggle: () => {},
    onFocusSearch: () => searchRef.current?.focus(),
    isSearchFocused: () => document.activeElement === searchRef.current,
  });
  const warningCount = all.filter((item) => item.severity === "warning").length;
  const errorCount = all.filter((item) => item.severity === "error").length;
  const summary = [
    errorCount ? `${errorCount} error${errorCount === 1 ? "" : "s"}` : "",
    warningCount ? `${warningCount} warning${warningCount === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" · ");

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="Workflows" counts={{ Workflows: all.length }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Workflows</h1>
          {workflows.data ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} total{summary ? ` · ${summary}` : ""}</span> : null}
        </div>
        <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-3"><div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <div className="skills-search touch-control flex h-8 w-[260px] min-w-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
            <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search workflows…"
              onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.blur(); }}
              className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" />
            <kbd className="ml-auto rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">/</kbd>
          </div>
          <button type="button" onClick={() => setNewWorkflowOpen(true)}
            className="touch-control flex h-8 shrink-0 items-center whitespace-nowrap rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90 active:scale-[0.97]">
            New workflow
          </button>
        </div>
      </div>
      <p className="mb-4 mt-0.5 text-xs text-text-faint">Create and edit saved workflow JavaScript. File changes take effect in a <b className="font-medium text-text">new Claude session</b>.</p>
      {workflows.isLoading ? <Message>Loading workflows…</Message>
        : workflows.isError ? <Message danger>Could not load workflows.</Message>
          : filtered.length === 0 ? query.trim() ? <Message>No workflows match your search.</Message> : <EmptyWorkflows onCreate={() => setNewWorkflowOpen(true)} />
            : <div className="space-y-4" aria-label="Workflow sources">{sections.map((section) => <section key={section.key}
                aria-label={`${section.heading} workflows`} className="overflow-clip rounded-panel border border-border-subtle bg-bg-raised">
              <div className="flex min-h-9 items-center gap-2 border-b border-border-subtle px-3 py-1 text-ui">
                <span className="font-medium text-text">{section.heading}</span><span className="tabular-nums text-text-faint">{section.items.length}</span>
                {section.pluginOwned ? <span className="ml-auto text-xs text-text-faint">Provided by plugin</span> : null}
              </div>
              <div aria-hidden="true" className="workflow-grid grid min-h-[30px] items-center border-b border-border-subtle bg-bg-app/30 py-1 pl-3 pr-2 text-xs text-text-faint">
                <span /><span className="workflow-primary-column">Workflow</span><span className="workflow-phases-column text-center">Phases</span><span>Load status</span><span />
              </div>
              <div role="list" aria-label={`${section.heading} workflows`}>{section.items.map((item) => <WorkflowRow key={item.surface.path}
                item={item} selected={selectedPath === item.surface.path} focused={rovingPath === item.surface.path}
                onSelect={() => { setFocusedPath(item.surface.path); select(item.surface.path); }} onFocus={() => setFocusedPath(item.surface.path)}
                rowRef={(element) => element ? rowRefs.current.set(item.surface.path, element) : rowRefs.current.delete(item.surface.path)} />)}</div>
            </section>)}</div>}
    </main>
    {selected && !panelCollapsed ? <WorkflowDetailPanel item={selected}
      onDirtyChange={(dirty) => { editorDirtyRef.current = dirty; }} onClose={() => {
      const path = selected.surface.path; select(null); requestAnimationFrame(() => rowRefs.current.get(path)?.focus());
    }} /> : null}
    <NewWorkflowModal open={newWorkflowOpen} onClose={() => setNewWorkflowOpen(false)} />
  </>;
}

function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>;
}
function EmptyWorkflows({ onCreate }: { onCreate: () => void }) {
  return <div className="flex flex-col items-center gap-3 rounded-panel border border-border-subtle bg-bg-raised px-8 py-12 text-center">
    <p className="text-body text-text-muted">No saved workflows in this scope.</p>
    <p className="max-w-[480px] text-xs leading-5 text-text-faint">Create a flat JavaScript workflow in the active scope. ccstack validates literal metadata without executing the script.</p>
    <button type="button" onClick={onCreate}
      className="touch-control mt-1 h-8 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90 active:scale-[0.97]">New workflow</button>
  </div>;
}

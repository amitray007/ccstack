import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAgents } from "../../hooks/useAgents";
import { useAgentControls } from "../../hooks/useAgentControls";
import { useSkillsKeyboard } from "../../hooks/useSkillsKeyboard";
import { scopeWriteTarget, useAppScope } from "../../contexts/ScopeContext";
import type { AgentListItem } from "../../lib/agents-api";
import { sourceGroupKey, sourceLabel } from "../../lib/skills-api";
import { rovingSkillPath } from "../../lib/skill-row-focus";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import type { UndoToastState } from "../skills/UndoToast";
import { AgentDetailPanel } from "./AgentDetailPanel";
import { NewAgentModal } from "./NewAgentModal";
import { AgentRow } from "./AgentRow";
import { AgentSectionHeader } from "./AgentSectionHeader";

interface AgentSection { key: string; heading: string; items: AgentListItem[]; pluginOwned: boolean }
function sectionsFor(agents: AgentListItem[]) {
  const groups = new Map<string, AgentSection>();
  for (const agent of agents) {
    const key = sourceGroupKey(agent.source);
    const group = groups.get(key);
    if (group) group.items.push(agent);
    else groups.set(key, { key, heading: agent.source.kind === "personal" ? "Personal" : sourceLabel(agent.source), items: [agent], pluginOwned: agent.isPluginAgent });
  }
  return [...groups.values()].sort((a, b) => a.key === "personal" ? -1 : b.key === "personal" ? 1 : b.items.length - a.items.length);
}

export function AgentsScreen({ onSelectionChange, onToastRequest, panelCollapsed = false, onNavigate, requestedSelectionId, requestedPluginId }: {
  onSelectionChange: (selected: boolean) => void;
  onToastRequest: (toast: UndoToastState | null) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
  requestedSelectionId?: string;
  requestedPluginId?: string;
}) {
  const { scope } = useAppScope();
  const targetSource = scopeWriteTarget(scope) === "project" ? "projectSettings" : "userSettings";
  const agents = useAgents(requestedPluginId);
  const { toggle, setSourceEnabled } = useAgentControls(onToastRequest);
  const [query, setQuery] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(requestedSelectionId ?? null);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dirtyRef = useRef(false);
  const all = useMemo(() => agents.data ?? [], [agents.data]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((agent) => agent.invocationName.toLowerCase().includes(needle)
      || (agent.frontmatter.description ?? "").toLowerCase().includes(needle)
      || agent.surface.path.toLowerCase().includes(needle));
  }, [all, query]);
  const sections = useMemo(() => sectionsFor(filtered), [filtered]);
  const completeSections = useMemo(() => sectionsFor(all), [all]);
  const rovingPath = rovingSkillPath(focusedPath, filtered.map((agent) => agent.surface.path));
  const selected = filtered.find((agent) => agent.surface.path === selectedPath) ?? null;
  const canToggle = useCallback((agent: AgentListItem) => !agent.isPluginAgent && agent.duplicatePaths.length === 0
    && (!agent.disabled || agent.denySources.includes(targetSource)), [targetSource]);
  const inertReason = useCallback((agent: AgentListItem) => agent.isPluginAgent
    ? "Plugin agents follow whole-plugin enablement."
    : agent.duplicatePaths.length > 0
      ? "Resolve the duplicate name before changing this agent individually; one deny rule would affect every collision."
      : "This agent is denied by another settings scope; remove that rule at its source.", []);

  const select = useCallback((path: string | null) => {
    if (dirtyRef.current && selectedPath !== null && !window.confirm("You have unsaved changes. Switch anyway? (Esc inside the editor reverts them.)")) return;
    dirtyRef.current = false;
    setSelectedPath((current) => current === path ? null : path);
  }, [selectedPath]);
  useEffect(() => onSelectionChange(selectedPath !== null), [onSelectionChange, selectedPath]);
  const focusAt = (index: number) => {
    const agent = filtered[index]; if (!agent) return;
    setFocusedPath(agent.surface.path); rowRefs.current.get(agent.surface.path)?.focus();
  };
  useSkillsKeyboard({
    onNext: (path) => { const index = filtered.findIndex((agent) => agent.surface.path === path); focusAt(index < 0 ? 0 : Math.min(index + 1, filtered.length - 1)); },
    onPrev: (path) => { const index = filtered.findIndex((agent) => agent.surface.path === path); focusAt(index < 0 ? 0 : Math.max(index - 1, 0)); },
    onOpen: (path) => { if (path) select(path); },
    onEscape: () => { if (selectedPath) { const path = selectedPath; select(null); requestAnimationFrame(() => rowRefs.current.get(path)?.focus()); } },
    onToggle: (path) => { const agent = filtered.find((item) => item.surface.path === path); if (agent && canToggle(agent)) void toggle(agent); },
    onFocusSearch: () => searchRef.current?.focus(),
    isSearchFocused: () => document.activeElement === searchRef.current,
  });
  const collisionCount = new Set(all.filter((agent) => agent.duplicatePaths.length > 0).map((agent) => `${sourceGroupKey(agent.source)}:${agent.invocationName}`)).size;
  const invalidCount = all.filter((agent) => agent.frontmatter.missingRequired.length > 0).length;

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="Agents" counts={{ Agents: all.length }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Agents</h1>
          {agents.data ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} total{collisionCount ? ` · ${collisionCount} name collision${collisionCount === 1 ? "" : "s"}` : ""}{invalidCount ? ` · ${invalidCount} invalid` : ""}</span> : null}
        </div>
        <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-3"><div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <div className="skills-search touch-control flex h-8 w-[260px] min-w-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
            <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search agents…"
              onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.blur(); }}
              className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" />
            <kbd className="ml-auto rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">/</kbd>
          </div>
          <button type="button" onClick={() => setNewAgentOpen(true)}
            className="touch-control flex h-8 shrink-0 items-center whitespace-nowrap rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90 active:scale-[0.97]">
            New agent
          </button>
        </div>
      </div>
      <p className="mb-4 mt-0.5 text-xs text-text-faint">Agent edits and delegation controls apply live. Duplicate names are ambiguous until renamed.</p>
      {agents.isLoading ? <Message>Loading agents…</Message> : agents.isError ? <Message danger>Could not load agents.</Message>
        : filtered.length === 0 ? query.trim() ? <Message>No agents match your search.</Message> : <EmptyAgents onCreate={() => setNewAgentOpen(true)} />
        : <div className="space-y-4" aria-label="Agent sources">{sections.map((section) => {
          const complete = completeSections.find((candidate) => candidate.key === section.key) ?? section;
          const allDisabled = complete.items.every((agent) => agent.disabled);
          const enableBlocked = complete.items.some((agent) => agent.disabled && !agent.denySources.includes(targetSource));
          return <section key={section.key} aria-label={`${section.heading} agents`} className="overflow-clip rounded-panel border border-border-subtle bg-bg-raised">
            <AgentSectionHeader heading={section.heading} count={section.items.length} pluginOwned={section.pluginOwned}
              allDisabled={allDisabled} enableBlocked={enableBlocked}
              onSetEnabled={(enabled) => setSourceEnabled(complete.key, complete.heading, enabled)} />
            <div aria-hidden="true" className="agent-grid grid min-h-[30px] items-center border-b border-border-subtle bg-bg-app/30 py-1 pl-3 pr-2 text-xs text-text-faint"><span /><span className="agent-primary-column">Agent</span><span className="agent-model-column">Model</span><span className="text-center">State</span><span /></div>
            <div role="list" aria-label={`${section.heading} agents`}>{section.items.map((item) => <AgentRow key={item.surface.path}
              item={item} selected={selectedPath === item.surface.path} focused={rovingPath === item.surface.path}
              canToggle={canToggle(item)} inertReason={inertReason(item)} onToggle={() => void toggle(item)}
              onSelect={() => { setFocusedPath(item.surface.path); select(item.surface.path); }} onFocus={() => setFocusedPath(item.surface.path)}
              rowRef={(element) => element ? rowRefs.current.set(item.surface.path, element) : rowRefs.current.delete(item.surface.path)} />)}</div>
          </section>;
        })}</div>}
    </main>
    {selected && !panelCollapsed ? <AgentDetailPanel item={selected} onDirtyChange={(dirty) => { dirtyRef.current = dirty; }}
      onClose={() => { const path = selected.surface.path; select(null); requestAnimationFrame(() => rowRefs.current.get(path)?.focus()); }} /> : null}
    <NewAgentModal open={newAgentOpen} onClose={() => setNewAgentOpen(false)} />
  </>;
}
function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>;
}
function EmptyAgents({ onCreate }: { onCreate: () => void }) {
  return <div className="flex flex-col items-center gap-3 rounded-panel border border-border-subtle bg-bg-raised px-8 py-12 text-center">
    <p className="text-body text-text-muted">No agents in this scope.</p>
    <p className="max-w-[480px] text-xs leading-5 text-text-faint">Create a Markdown agent definition with validated name and description frontmatter.</p>
    <button type="button" onClick={onCreate}
      className="touch-control mt-1 h-8 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90 active:scale-[0.97]">New agent</button>
  </div>;
}

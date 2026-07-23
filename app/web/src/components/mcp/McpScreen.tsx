import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, LockKeyhole, Plus } from "lucide-react";
import { useMcp } from "../../hooks/useMcp";
import type { McpServerListItem } from "../../lib/mcp-api";
import { rovingSkillPath } from "../../lib/skill-row-focus";
import { useSkillsKeyboard } from "../../hooks/useSkillsKeyboard";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { McpDetailPanel } from "./McpDetailPanel";
import { NewMcpModal } from "./NewMcpModal";
import { McpRow } from "./McpRow";
import type { UndoToastState } from "../skills/UndoToast";
import { useMcpEnablement } from "../../hooks/useMcpEnablement";
import { useAppScope, type ActiveScope } from "../../contexts/ScopeContext";

interface McpSection { key: string; heading: string; items: McpServerListItem[] }

function sectionHeading(item: McpServerListItem, scopeKind: ActiveScope["kind"]) {
  if (item.source.kind === "connector") return "Global · Claude.ai connectors";
  if (item.source.kind === "plugin") return `${scopeKind === "user" ? "Global" : "Project"} plugin · ${item.source.label}`;
  if (item.source.kind === "local") return "Local · private to this project";
  if (item.source.kind === "project") return `${item.source.label} · shared project config`;
  if (item.source.kind === "user") return "Global · User";
  if (item.source.kind === "managed") return "Global · Managed";
  return item.source.label;
}

function sectionsFor(items: McpServerListItem[], scopeKind: ActiveScope["kind"]): McpSection[] {
  const groups = new Map<string, McpSection>();
  for (const item of items) {
    const group = groups.get(item.source.key);
    if (group) group.items.push(item);
    else groups.set(item.source.key, { key: item.source.key, heading: sectionHeading(item, scopeKind), items: [item] });
  }
  return [...groups.values()];
}

export function McpScreen({ onSelectionChange, onToastRequest, panelCollapsed = false, onNavigate, requestedSelectionId }: {
  onSelectionChange: (selected: boolean) => void;
  onToastRequest: (toast: UndoToastState | null) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
  requestedSelectionId?: string;
}) {
  const mcp = useMcp();
  const { scope } = useAppScope();
  const { toggle } = useMcpEnablement(onToastRequest);
  const [query, setQuery] = useState("");
  const [newMcpOpen, setNewMcpOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(requestedSelectionId ?? null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const all = useMemo(() => mcp.data?.servers ?? [], [mcp.data?.servers]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((item) => item.name.toLowerCase().includes(needle)
      || item.endpointLabel.toLowerCase().includes(needle)
      || item.source.label.toLowerCase().includes(needle)
      || item.diagnostics.some((diagnostic) => diagnostic.message.toLowerCase().includes(needle)));
  }, [all, query]);
  const sections = useMemo(() => sectionsFor(filtered, scope.kind), [filtered, scope.kind]);
  const rovingId = rovingSkillPath(focusedId, filtered.map((item) => item.id));
  const selected = filtered.find((item) => item.id === selectedId) ?? null;
  const select = useCallback((id: string | null) => setSelectedId((current) => current === id ? null : id), []);
  useEffect(() => onSelectionChange(selectedId !== null), [onSelectionChange, selectedId]);
  const focusAt = (index: number) => {
    const item = filtered[index]; if (!item) return;
    setFocusedId(item.id); rowRefs.current.get(item.id)?.focus();
  };
  useSkillsKeyboard({
    onNext: (id) => { const index = filtered.findIndex((item) => item.id === id); focusAt(index < 0 ? 0 : Math.min(index + 1, filtered.length - 1)); },
    onPrev: (id) => { const index = filtered.findIndex((item) => item.id === id); focusAt(index < 0 ? 0 : Math.max(index - 1, 0)); },
    onOpen: (id) => { if (id) select(id); },
    onEscape: () => { if (selectedId) { const id = selectedId; select(null); requestAnimationFrame(() => rowRefs.current.get(id)?.focus()); } },
    onToggle: (id) => {
      const item = filtered.find((server) => server.id === id);
      if (item?.enablement.canToggle) void toggle(item);
    },
    onFocusSearch: () => searchRef.current?.focus(),
    isSearchFocused: () => document.activeElement === searchRef.current,
  });

  const pendingCount = all.filter((item) => item.access === "pending").length;
  const warningCount = all.filter((item) => item.diagnostics.some((diagnostic) => diagnostic.severity === "warning")).length;
  const summary = [
    pendingCount ? `${pendingCount} pending` : "",
    warningCount ? `${warningCount} warning${warningCount === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" · ");

  return <>
    <main className="mcp-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="MCP" counts={{ MCP: all.length }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">MCP</h1>
          {mcp.data ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} total{summary ? ` · ${summary}` : ""}</span> : null}
        </div>
        <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-3"><div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <div className="skills-search touch-control flex h-8 w-[260px] min-w-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
            <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search MCP servers…" aria-label="Search MCP servers"
              className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" />
            <kbd className="ml-auto rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">/</kbd>
          </div>
          <button type="button" onClick={() => setNewMcpOpen(true)}
            className="touch-control flex h-8 shrink-0 items-center gap-1.5 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97]">
            <Plus size={14} /><span>Add MCP</span>
          </button>
        </div>
      </div>
      <p className="mb-4 mt-0.5 text-xs text-text-faint">
        {scope.kind === "user"
          ? "Global scope manages User definitions, global plugins, connectors, and managed policy."
          : "Project scope manages shared and private project definitions plus project plugins."}{" "}
        Connection checks never run automatically; configuration changes require a <b className="font-medium text-text">new Claude session</b>.
      </p>

      {mcp.data?.managedExclusive ? <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-border bg-bg-raised px-3 py-2.5 text-xs leading-5 text-text-muted">
        <LockKeyhole size={15} className="mt-0.5 shrink-0 text-text-faint" /><span><b className="font-medium text-text">Managed configuration has exclusive control.</b> Other MCP definitions are suppressed.</span>
      </div> : null}
      {mcp.data?.issues.length ? <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-warn/30 bg-bg-raised px-3 py-2.5 text-xs leading-5 text-warn">
        <AlertTriangle size={15} className="mt-0.5 shrink-0" /><div><b className="font-medium">{mcp.data.issues.length} inventory finding{mcp.data.issues.length === 1 ? "" : "s"}</b><div className="text-text-faint">{mcp.data.issues.map((issue) => issue.message).join(" ")}</div></div>
      </div> : null}

      {mcp.isLoading ? <Message>Loading MCP configuration…</Message>
        : mcp.isError ? <Message danger>Could not load MCP configuration.</Message>
          : filtered.length === 0 ? query.trim() ? <Message>No MCP servers match your search.</Message> : <EmptyMcp />
            : <div className="space-y-4" aria-label="MCP server sources">{sections.map((section) => <section key={section.key}
                aria-label={`${section.heading} MCP servers`} className="overflow-clip rounded-panel border border-border-subtle bg-bg-raised">
              <div className="flex min-h-9 items-center gap-2 border-b border-border-subtle px-3 py-1 text-ui">
                <span className="font-medium text-text">{section.heading}</span><span className="tabular-nums text-text-faint">{section.items.length}</span>
              </div>
              <div aria-hidden="true" className="mcp-grid grid min-h-[30px] items-center border-b border-border-subtle bg-bg-app/30 py-1 pl-3 pr-2 text-xs text-text-faint">
                <span /><span /><span className="mcp-primary-column">Server</span><span className="mcp-transport-column">Transport</span><span className="mcp-access-column">Access</span><span className="mcp-connection-column">Connection</span><span />
              </div>
              <div role="list" aria-label={`${section.heading} MCP servers`}>{section.items.map((item) => <McpRow key={item.id}
                item={item} selected={selectedId === item.id} focused={rovingId === item.id}
                onSelect={() => { setFocusedId(item.id); select(item.id); }} onFocus={() => setFocusedId(item.id)}
                onToggle={() => void toggle(item)}
                rowRef={(element) => element ? rowRefs.current.set(item.id, element) : rowRefs.current.delete(item.id)} />)}</div>
            </section>)}</div>}
    </main>
    {selected && !panelCollapsed ? <McpDetailPanel item={selected} onToggle={() => void toggle(selected)} onClose={() => {
      const id = selected.id; select(null); requestAnimationFrame(() => rowRefs.current.get(id)?.focus());
    }} /> : null}
    <NewMcpModal open={newMcpOpen} onClose={() => setNewMcpOpen(false)} />
  </>;
}

function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>;
}

function EmptyMcp() {
  return <div className="flex flex-col items-center gap-2 rounded-panel border border-border-subtle bg-bg-raised px-8 py-12 text-center">
    <p className="text-body text-text-muted">No MCP servers in this scope.</p>
    <p className="max-w-[500px] text-xs leading-5 text-text-faint">This first MCP slice inventories existing configuration safely. Add, edit, approval, and removal controls will follow the verified read model.</p>
  </div>;
}

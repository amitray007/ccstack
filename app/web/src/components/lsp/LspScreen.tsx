import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Plus, Puzzle, ShieldAlert } from "lucide-react";
import { useAppScope } from "../../contexts/ScopeContext";
import { useLsp } from "../../hooks/useLsp";
import { useLspEnablement } from "../../hooks/useLspEnablement";
import { useSkillsKeyboard } from "../../hooks/useSkillsKeyboard";
import type { LspInstallScope, LspServerListItem } from "../../lib/lsp-api";
import { rovingSkillPath } from "../../lib/skill-row-focus";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import type { UndoToastState } from "../skills/UndoToast";
import { LspDetailPanel } from "./LspDetailPanel";
import { LspRow } from "./LspRow";
import { NewLspModal } from "./NewLspModal";

interface LspSection {
  key: LspInstallScope;
  heading: string;
  items: LspServerListItem[];
}

function sectionHeading(scope: LspInstallScope) {
  if (scope === "user") return "Global · User plugins";
  if (scope === "managed") return "Global · Managed plugins";
  if (scope === "project") return "Project · shared plugins";
  return "Local · private plugins";
}

function sectionsFor(items: LspServerListItem[]): LspSection[] {
  const order: LspInstallScope[] = ["user", "managed", "project", "local"];
  return order.flatMap((scope) => {
    const scoped = items.filter((item) => item.installScope === scope);
    return scoped.length ? [{ key: scope, heading: sectionHeading(scope), items: scoped }] : [];
  });
}

export function LspScreen({ onSelectionChange, onToastRequest, panelCollapsed = false, onNavigate, requestedSelectionId }: {
  onSelectionChange: (selected: boolean) => void;
  onToastRequest: (toast: UndoToastState | null) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
  requestedSelectionId?: string;
}) {
  const lsp = useLsp();
  const { scope } = useAppScope();
  const { toggle } = useLspEnablement(onToastRequest);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(requestedSelectionId ?? null);
  const [newLspOpen, setNewLspOpen] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const all = useMemo(() => lsp.data?.servers ?? [], [lsp.data?.servers]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((item) =>
      item.name.toLowerCase().includes(needle) ||
      item.pluginDisplayName.toLowerCase().includes(needle) ||
      item.pluginId.toLowerCase().includes(needle) ||
      item.configuration.command?.toLowerCase().includes(needle) ||
      item.configuration.extensions.some((mapping) =>
        mapping.extension.toLowerCase().includes(needle) ||
        mapping.language.toLowerCase().includes(needle)
      ) ||
      item.diagnostics.some((diagnostic) => diagnostic.message.toLowerCase().includes(needle))
    );
  }, [all, query]);
  const sections = useMemo(() => sectionsFor(filtered), [filtered]);
  const rovingId = rovingSkillPath(focusedId, filtered.map((item) => item.id));
  const selected = filtered.find((item) => item.id === selectedId) ?? null;
  const select = useCallback((id: string | null) => {
    setSelectedId((current) => current === id ? null : id);
  }, []);

  useEffect(() => onSelectionChange(selectedId !== null), [onSelectionChange, selectedId]);

  const focusAt = (index: number) => {
    const item = filtered[index];
    if (!item) return;
    setFocusedId(item.id);
    rowRefs.current.get(item.id)?.focus();
  };

  useSkillsKeyboard({
    onNext: (id) => {
      const index = filtered.findIndex((item) => item.id === id);
      focusAt(index < 0 ? 0 : Math.min(index + 1, filtered.length - 1));
    },
    onPrev: (id) => {
      const index = filtered.findIndex((item) => item.id === id);
      focusAt(index < 0 ? 0 : Math.max(index - 1, 0));
    },
    onOpen: (id) => { if (id) select(id); },
    onEscape: () => {
      if (!selectedId) return;
      const id = selectedId;
      select(null);
      requestAnimationFrame(() => rowRefs.current.get(id)?.focus());
    },
    onToggle: (id) => {
      const item = filtered.find((server) => server.id === id);
      if (item?.canToggle) void toggle(item);
    },
    onFocusSearch: () => searchRef.current?.focus(),
    isSearchFocused: () => document.activeElement === searchRef.current,
  });

  const missingCount = all.filter((item) => item.effectiveEnabled && item.binary.status === "missing").length;
  const conflictCount = all.filter((item) => item.conflicts.length > 0).length;
  const invalidCount = all.filter((item) => !item.valid).length;
  const summary = [
    missingCount ? `${missingCount} missing` : "",
    conflictCount ? `${conflictCount} conflicting` : "",
    invalidCount ? `${invalidCount} invalid` : "",
  ].filter(Boolean).join(" · ");
  const recommendation = lsp.data?.recommendation;

  return <>
    <main className="lsp-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CompactNav activeLabel="LSP" counts={{ LSP: all.length }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">LSP</h1>
          {lsp.data ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} total{summary ? ` · ${summary}` : ""}</span> : null}
        </div>
        <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-3">
          <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <div className="skills-search touch-control flex h-8 w-[260px] min-w-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
            <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder="Search LSP servers…" aria-label="Search LSP servers"
              className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" />
            <kbd className="ml-auto rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">/</kbd>
          </div>
          <button type="button" onClick={() => setNewLspOpen(true)}
            className="touch-control flex h-8 shrink-0 items-center gap-1.5 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97]">
            <Plus size={14} /><span>Add LSP</span>
          </button>
        </div>
      </div>
      <p className="mb-4 mt-0.5 text-xs leading-5 text-text-faint">
        {scope.kind === "user"
          ? "Global scope shows LSP servers from User and Managed plugin installations."
          : "Project scope shows only Project and Local plugin installations for this folder."}{" "}
        Servers start lazily when Claude touches a matching file; plugin changes require a <b className="font-medium text-text">new Claude session</b>.
      </p>

      {scope.kind === "user" && recommendation && recommendation.status !== "enabled" ? <div
        className="mb-4 flex items-start gap-2.5 rounded-panel border border-warn/30 bg-bg-raised px-3 py-2.5 text-xs leading-5 text-warn">
        <ShieldAlert size={15} className="mt-0.5 shrink-0" />
        <div><b className="font-medium">LSP recommendations are {recommendation.status === "auto-disabled" ? "auto-disabled" : "disabled"}.</b>
          <div className="text-text-faint">{recommendation.status === "auto-disabled"
            ? `${recommendation.ignoredCount} dismissed suggestions reached Claude's five-dismissal latch.`
            : "Claude's private recommendation state disables suggestions."} This state is read-only in ccstack.</div>
        </div>
      </div> : null}

      {lsp.data?.issues.length ? <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-warn/30 bg-bg-raised px-3 py-2.5 text-xs leading-5 text-warn">
        <AlertTriangle size={15} className="mt-0.5 shrink-0" />
        <div><b className="font-medium">{lsp.data.issues.length} inventory finding{lsp.data.issues.length === 1 ? "" : "s"}</b>
          <div className="text-text-faint">{lsp.data.issues.map((issue) => issue.message).join(" ")}</div>
        </div>
      </div> : null}

      {lsp.isLoading ? <Message>Loading LSP configuration…</Message>
        : lsp.isError ? <Message danger>Could not load LSP configuration.</Message>
          : filtered.length === 0 ? query.trim()
            ? <Message>No LSP servers match your search.</Message>
            : <EmptyLsp scopeKind={scope.kind} onAdd={() => setNewLspOpen(true)}
              onManagePlugins={() => onNavigate("Plugins")} />
            : <div className="space-y-4" aria-label="LSP server sources">{sections.map((section) =>
              <section key={section.key} aria-label={`${section.heading} LSP servers`}
                className="overflow-clip rounded-panel border border-border-subtle bg-bg-raised">
                <div className="flex min-h-9 items-center gap-2 border-b border-border-subtle px-3 py-1 text-ui">
                  <span className="font-medium text-text">{section.heading}</span>
                  <span className="tabular-nums text-text-faint">{section.items.length}</span>
                </div>
                <div aria-hidden="true" className="lsp-grid grid min-h-[30px] items-center border-b border-border-subtle bg-bg-app/30 py-1 pl-3 pr-2 text-xs text-text-faint">
                  <span /><span /><span className="lsp-primary-column">Server</span><span className="lsp-languages-column">Languages</span><span className="lsp-binary-column">Binary</span><span className="lsp-plugin-column">Plugin</span><span />
                </div>
                <div role="list" aria-label={`${section.heading} LSP servers`}>{section.items.map((item) =>
                  <LspRow key={item.id} item={item} selected={selectedId === item.id}
                    focused={rovingId === item.id}
                    onSelect={() => { setFocusedId(item.id); select(item.id); }}
                    onFocus={() => setFocusedId(item.id)}
                    onToggle={() => void toggle(item)}
                    rowRef={(element) => element
                      ? rowRefs.current.set(item.id, element)
                      : rowRefs.current.delete(item.id)} />
                )}</div>
              </section>
            )}</div>}
    </main>
    {selected && !panelCollapsed ? <LspDetailPanel item={selected}
      onToggle={() => void toggle(selected)} onNavigate={onNavigate}
      onClose={() => {
        const id = selected.id;
        select(null);
        requestAnimationFrame(() => rowRefs.current.get(id)?.focus());
      }} /> : null}
    <NewLspModal open={newLspOpen} onClose={() => setNewLspOpen(false)} />
  </>;
}

function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>;
}

function EmptyLsp({ scopeKind, onAdd, onManagePlugins }: {
  scopeKind: "user" | "project";
  onAdd: () => void;
  onManagePlugins: () => void;
}) {
  return <div className="flex flex-col items-center gap-2 rounded-panel border border-border-subtle bg-bg-raised px-8 py-12 text-center">
    <p className="text-body text-text-muted">No LSP servers in this scope.</p>
    <p className="max-w-[520px] text-xs leading-5 text-text-faint">
      Add a focused custom plugin at {scopeKind === "user" ? "User scope for global availability" : "Project or Local scope for this folder"}, or install an existing LSP plugin.
    </p>
    <div className="mt-2 flex flex-wrap justify-center gap-2">
      <button type="button" onClick={onAdd}
        className="touch-control flex h-9 items-center gap-2 rounded-control bg-primary px-3 text-xs font-medium text-primary-fg active:scale-[0.97]">
        <Plus size={14} /> Add custom LSP
      </button>
      <button type="button" onClick={onManagePlugins}
        className="touch-control flex h-9 items-center gap-2 rounded-control border border-border px-3 text-xs font-medium text-text hover:bg-bg-hover active:scale-[0.97]">
        <Puzzle size={14} /> Manage plugins
      </button>
    </div>
  </div>;
}

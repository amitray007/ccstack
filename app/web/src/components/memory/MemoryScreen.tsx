import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, Eye, FileText, Layers3, Pencil, Plus, ToggleLeft, ToggleRight, Trash2, WrapText, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useAgentMemory } from "../../hooks/useAgentMemory";
import { useMemory, useMemoryContent } from "../../hooks/useMemory";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import {
  applyMemoryOperation,
  previewMemoryOperation,
  type MemoryListItem,
  type MemoryMutationOperation,
} from "../../lib/memory-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { SettingsReview } from "../settings/SettingsReview";
import { CodeEditor } from "../skills/CodeEditor";
import { MarkdownPreview } from "../skills/MarkdownPreview";
import { PanelSash } from "../skills/PanelSash";
import { AgentMemoryPanel, AgentMemorySection } from "./AgentMemorySection";
import { EffectiveMemoryModal } from "./EffectiveMemoryModal";
import { MemoryEditorModal } from "./MemoryEditorModal";

export function MemoryScreen({ onSelectionChange, panelCollapsed = false, onNavigate }: {
  onSelectionChange: (selected: boolean) => void; panelCollapsed?: boolean; onNavigate: (label: string) => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const memory = useMemory();
  const agentMemory = useAgentMemory();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedAgentMemoryId, setSelectedAgentMemoryId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [effectiveOpen, setEffectiveOpen] = useState(false);
  const [preview, setPreview] = useState<SettingsMutationPreview<MemoryMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = useMemo(() => memory.data?.files ?? [], [memory.data]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? all.filter((item) => `${item.name} ${item.path} ${item.sourceLabel} ${item.loadNote}`.toLowerCase().includes(needle)) : all;
  }, [all, query]);
  const filteredAgentMemory = useMemo(() => {
    if (!agentMemory.data) return undefined;
    const needle = query.trim().toLowerCase();
    return {
      ...agentMemory.data,
      records: needle
        ? agentMemory.data.records.filter((record) =>
          `${record.agentName} ${record.path} ${record.scope} ${record.diagnostics.join(" ")} ${record.files.map((file) => file.relativePath).join(" ")}`
            .toLowerCase().includes(needle))
        : agentMemory.data.records,
    };
  }, [agentMemory.data, query]);
  const selected = all.find((item) => item.id === selectedId) ?? null;
  const selectedAgentMemory = agentMemory.data?.records.find((item) => item.id === selectedAgentMemoryId) ?? null;
  useEffect(() => onSelectionChange(selectedId !== null || selectedAgentMemoryId !== null),
    [onSelectionChange, selectedAgentMemoryId, selectedId]);
  const groups = [
    { key: "instructions", label: "Human-authored instructions", items: filtered.filter((item) => !item.runtimeOwned) },
    { key: "runtime", label: "Claude-owned auto memory", items: filtered.filter((item) => item.runtimeOwned) },
  ];

  async function prepare(operation: MemoryMutationOperation) {
    setBusy(true); setError(null);
    try { setPreview(await previewMemoryOperation(operation, scope.kind, projectDir)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not prepare this memory change."); }
    finally { setBusy(false); }
  }
  async function applyPreview() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      await applyMemoryOperation(preview, scope.kind, projectDir);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memory"] }),
        queryClient.invalidateQueries({ queryKey: ["memory-content"] }),
      ]);
      setPreview(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not apply this memory change."); }
    finally { setBusy(false); }
  }
  const settingsScope = scope.kind === "project" ? "project" : "user";

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="Memory" counts={{ Memory: all.length }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Memory</h1>
          {memory.data ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} files</span> : null}</div>
        <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-2"><div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <div className="skills-search touch-control flex h-8 w-[235px] min-w-0 items-center rounded-control border border-border bg-bg-raised px-2.5">
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search memory…"
              className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" /></div>
          <button type="button" onClick={() => setCreateOpen(true)}
            className="touch-control flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97]"><Plus size={14} /> Add file</button>
        </div>
      </div>
      <p className="mb-4 mt-0.5 text-xs text-text-faint">Instruction Markdown loads in new sessions; scoped and nested files load when Claude reads matching paths. Auto memory is runtime-owned.</p>
      <button type="button" onClick={() => setEffectiveOpen(true)}
        className="mb-4 flex w-full items-center gap-3 rounded-panel border border-border-subtle bg-bg-raised px-3 py-2.5 text-left hover:bg-bg-hover">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><Layers3 size={15} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-text">Effective memory</span>
          <span className="mt-0.5 block truncate text-[11px] text-text-faint">Preview the ordered context, import approvals, exclusions, and conditional rules for a directory.</span>
        </span>
        <span className="shrink-0 text-[11px] text-text-faint">View stack</span>
      </button>
      <div className="mb-4 flex items-center justify-between gap-3 rounded-panel border border-border-subtle bg-bg-raised px-3 py-2.5">
        <div className="min-w-0"><div className="text-xs font-medium text-text">Auto memory {memory.data?.autoMemoryEnabled ? "enabled" : "disabled"}</div>
          <div className="mt-0.5 text-[11px] text-text-faint">Configured by {memory.data?.autoMemorySource ?? "Claude default"} · applies to new sessions.</div></div>
        <button type="button" onClick={() => void prepare({ action: "set-auto-memory", scope: settingsScope, enabled: !memory.data?.autoMemoryEnabled })}
          className="touch-control flex h-8 shrink-0 items-center gap-2 rounded-control border border-border px-3 text-xs text-text-muted active:scale-[0.97]">
          {memory.data?.autoMemoryEnabled ? <ToggleRight size={16} /> : <ToggleLeft size={16} />} {memory.data?.autoMemoryEnabled ? "Disable" : "Enable"}
        </button>
      </div>
      {memory.data?.issues.map((issue) => <div key={issue} className="mb-3 flex items-start gap-2 rounded-panel border border-warn/30 px-3 py-2 text-xs leading-5 text-warn"><AlertTriangle size={14} className="mt-0.5" />{issue}</div>)}
      {memory.isLoading ? <Message>Loading memory…</Message> : memory.isError ? <Message danger>Could not load memory.</Message>
        : <div className="space-y-4">{groups.map((group) => group.items.length ? <section key={group.key} className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
          <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-3"><BookOpen size={14} className="text-text-faint" />
            <span className="text-ui font-medium text-text">{group.label}</span><span className="text-xs text-text-faint">{group.items.length}</span></div>
          <div className="grid min-h-[30px] grid-cols-[28px_minmax(0,1.3fr)_minmax(120px,0.8fr)_96px] items-center border-b border-border-subtle bg-bg-app/30 px-3 text-xs text-text-faint max-[620px]:grid-cols-[28px_minmax(0,1fr)_82px]">
            <span /><span>File</span><span className="max-[620px]:hidden">Load</span><span>Size</span></div>
          {group.items.map((item) => <button key={item.id} type="button" onClick={() => {
            setSelectedAgentMemoryId(null);
            setSelectedId((current) => current === item.id ? null : item.id);
          }}
            className={`grid min-h-12 w-full grid-cols-[28px_minmax(0,1.3fr)_minmax(120px,0.8fr)_96px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[620px]:grid-cols-[28px_minmax(0,1fr)_82px] ${selectedId === item.id ? "bg-bg-active" : ""}`}>
            <span className={item.enabled ? "text-text-faint" : "text-warn"}><FileText size={14} /></span>
            <span className="min-w-0 overflow-hidden pr-3"><span className="block truncate text-ui font-medium text-text">{item.name}</span><span className="block truncate font-mono text-[11px] text-text-faint">{item.sourceLabel}</span></span>
            <span className="min-w-0 truncate pr-3 text-xs text-text-faint max-[620px]:hidden">{item.loadNote}</span>
            <span className="text-[11px] tabular-nums text-text-faint">{item.lines} lines</span>
          </button>)}
        </section> : null)}
          <AgentMemorySection inventory={filteredAgentMemory} selectedId={selectedAgentMemoryId}
            loading={agentMemory.isLoading} error={agentMemory.isError}
            onSelect={(id) => { setSelectedId(null); setSelectedAgentMemoryId(id); }} />
        </div>}
    </main>
    {selected && !panelCollapsed ? <MemoryPanel item={selected} onClose={() => setSelectedId(null)}
      onReview={(operation) => void prepare(operation)} settingsScope={settingsScope} /> : null}
    {selectedAgentMemory && !panelCollapsed
      ? <AgentMemoryPanel record={selectedAgentMemory} onClose={() => setSelectedAgentMemoryId(null)} />
      : null}
    <MemoryEditorModal open={createOpen} onClose={() => setCreateOpen(false)} />
    <EffectiveMemoryModal open={effectiveOpen} onClose={() => setEffectiveOpen(false)} />
    {preview ? <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"><div role="dialog" aria-modal="true"
      className="flex max-h-[min(800px,calc(100vh-32px))] w-[min(760px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <SettingsReview preview={preview} busy={busy} error={error} onBack={() => { setPreview(null); setError(null); }} onApply={() => void applyPreview()} />
    </div></div> : null}
    {!preview && error ? <div role="alert" className="fixed bottom-10 left-1/2 z-[var(--z-toast)] -translate-x-1/2 rounded-panel border border-danger/30 bg-bg-raised px-4 py-2.5 text-xs text-danger shadow-[var(--shadow-medium)]">{error}</div> : null}
  </>;
}

function MemoryPanel({ item, onClose, onReview, settingsScope }: {
  item: MemoryListItem; onClose: () => void; onReview: (operation: MemoryMutationOperation) => void; settingsScope: "user" | "project";
}) {
  const content = useMemoryContent(item.id);
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [contentView, setContentView] = useState<"source" | "resolved">("source");
  const [draft, setDraft] = useState("");
  const [wrap, setWrap] = useState(true);
  const toggleScope = item.kind === "local" ? "local" : settingsScope;
  useEffect(() => { if (content.data) setDraft(content.data.content); }, [content.data]);
  useEffect(() => {
    setMode("view");
    setContentView("source");
  }, [item.id]);
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle pl-4 pr-3">
        <FileText size={14} className="text-text-faint" /><span className="min-w-0 flex-1 truncate font-medium text-text">{item.name}</span>
        {mode === "view" && content.data?.resolution?.imports.length ? (
          <div className="flex h-7 items-center rounded-control border border-border-subtle bg-bg-raised p-0.5" aria-label="Memory content view">
            <button
              type="button"
              aria-pressed={contentView === "source"}
              onClick={() => setContentView("source")}
              className={`h-6 rounded-[5px] px-2 text-[11px] ${contentView === "source" ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}
            >
              Source
            </button>
            <button
              type="button"
              aria-pressed={contentView === "resolved"}
              onClick={() => setContentView("resolved")}
              className={`h-6 rounded-[5px] px-2 text-[11px] ${contentView === "resolved" ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}
            >
              Resolved
            </button>
          </div>
        ) : null}
        {item.editable ? <button type="button" onClick={() => setMode((current) => current === "view" ? "edit" : "view")} title={mode === "view" ? "Edit Markdown" : "View rendered Markdown"}
          className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]">{mode === "view" ? <Pencil size={14} /> : <Eye size={14} />}</button> : null}
        {mode === "edit" ? <button type="button" onClick={() => setWrap((value) => !value)} title="Toggle text wrapping"
          className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><WrapText size={14} /></button> : null}
        <button type="button" onClick={onClose} aria-label="Close" className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><X size={14} /></button>
      </div>
      <div className="border-b border-border-subtle bg-bg-raised px-4 py-2.5">
        <div className="truncate font-mono text-[11px] text-text-faint" title={item.path}>{item.path}</div>
        <div className="mt-1 text-[11px] text-text-muted">{item.loadNote}</div>
        {content.data?.resolution?.imports.length ? (
          <div className="mt-1.5 text-[11px] leading-4 text-text-faint">
            {content.data.resolution.imports.length} import{content.data.resolution.imports.length === 1 ? "" : "s"} found
            {content.data.resolution.diagnostics.length
              ? ` · ${content.data.resolution.diagnostics.length} unresolved`
              : ""}
            {contentView === "resolved"
              ? " · Preview only; Claude’s external-import approvals are not evaluated here."
              : ""}
          </div>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {content.isLoading ? <div className="p-6 text-xs text-text-faint">Loading Markdown…</div>
          : mode === "view" ? <div className="h-full overflow-y-auto"><MarkdownPreview
            content={contentView === "resolved"
              ? content.data?.resolution?.expanded ?? content.data?.content ?? ""
              : content.data?.content ?? ""}
            documentName={item.name}
          /></div>
          : <CodeEditor value={draft} onChange={setDraft} mode="body" wrapLines={wrap} aria-label={`${item.name} Markdown editor`} />}
      </div>
      {item.meter ? <div className="border-t border-border-subtle px-4 py-2 text-[11px] text-text-faint">
        MEMORY.md startup budget · {item.meter.lines}/{item.meter.maxLines} lines · {Math.ceil(item.meter.bytes / 1024)}/{Math.ceil(item.meter.maxBytes / 1024)} KB
      </div> : null}
      <div className="flex min-h-12 flex-none items-center gap-2 border-t border-border-subtle px-3">
        {item.editable ? <>
          <button type="button" onClick={() => onReview({ action: "set-enabled", id: item.id, scope: toggleScope, enabled: !item.enabled })}
            className="touch-control h-8 rounded-control border border-border px-3 text-xs text-text-muted active:scale-[0.97]">{item.enabled ? "Exclude" : "Include"}</button>
          <button type="button" onClick={() => onReview({ action: "delete", id: item.id })}
            className="touch-control h-8 rounded-control border border-danger/30 px-3 text-xs text-danger active:scale-[0.97]"><Trash2 size={13} className="inline-block" /> Remove</button>
          {mode === "edit" && draft !== content.data?.content ? <button type="button" onClick={() => onReview({ action: "update", id: item.id, content: draft })}
            className="touch-control ml-auto h-8 rounded-control bg-primary px-3 text-xs font-medium text-primary-fg active:scale-[0.97]">Review changes</button> : null}
        </> : <span className="text-[11px] text-text-faint">Claude-owned runtime memory · display only</span>}
      </div>
    </aside>
  </div>;
}
function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) { return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>; }

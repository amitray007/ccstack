import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Pencil, Plus, Power, ShieldAlert, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useHooks } from "../../hooks/useHooks";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import {
  applyHookOperation,
  previewHookOperation,
  type HookListItem,
  type HookMutationOperation,
} from "../../lib/hooks-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { SettingsReview } from "../settings/SettingsReview";
import { PanelSash } from "../skills/PanelSash";
import { HookEditorModal } from "./HookEditorModal";

export function HooksScreen({ onSelectionChange, panelCollapsed = false, onNavigate, requestedSelectionId }: {
  onSelectionChange: (selected: boolean) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
  requestedSelectionId?: string;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const hooks = useHooks();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(requestedSelectionId ?? null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<HookListItem | undefined>();
  const [preview, setPreview] = useState<SettingsMutationPreview<HookMutationOperation> | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const all = useMemo(() => hooks.data?.hooks ?? [], [hooks.data]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((item) => `${item.event} ${item.matcher ?? ""} ${item.handler.type} ${summary(item)} ${item.source.label}`.toLowerCase().includes(needle));
  }, [all, query]);
  const selected = all.find((item) => item.id === selectedId) ?? null;
  const sections = useMemo(() => {
    const groups = new Map<string, HookListItem[]>();
    for (const item of filtered) groups.set(item.event, [...(groups.get(item.event) ?? []), item]);
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filtered]);
  useEffect(() => onSelectionChange(selectedId !== null), [onSelectionChange, selectedId]);

  async function prepare(operation: HookMutationOperation) {
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      setPreview(await previewHookOperation(operation, projectDir));
    } catch (reason) {
      setPreviewError(reason instanceof Error ? reason.message : "Could not prepare this hook change.");
    } finally {
      setPreviewBusy(false);
    }
  }
  async function applyPreview() {
    if (!preview || previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      await applyHookOperation(preview, projectDir);
      await queryClient.invalidateQueries({ queryKey: ["hooks"] });
      setPreview(null);
      setSelectedId(null);
    } catch (reason) {
      setPreviewError(reason instanceof Error ? reason.message : "Could not apply this hook change.");
    } finally {
      setPreviewBusy(false);
    }
  }
  const toggleScope = scope.kind === "project" ? "project" : "user";

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CompactNav activeLabel="Hooks" counts={{ Hooks: all.length }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Hooks</h1>
          {hooks.data ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} handlers</span> : null}
        </div>
        <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-2">
          <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <div className="skills-search touch-control flex h-8 w-[250px] min-w-0 items-center rounded-control border border-border bg-bg-raised px-2.5">
            <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder="Search hooks…" className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" />
          </div>
          <button type="button" onClick={() => { setEditing(undefined); setEditorOpen(true); }}
            className="touch-control flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97]">
            <Plus size={14} /> Add hook
          </button>
        </div>
      </div>
      <p className="mb-4 mt-0.5 text-xs text-text-faint">Settings hooks apply live. Plugin hooks need <span className="font-mono">/reload-plugins</span>; every handler runs outside the sandbox.</p>
      {hooks.data?.disableAllHooks ? <Banner warning title="All configurable hooks are disabled">
        Set by {hooks.data.disableAllSource ?? "an effective settings source"}. Managed hooks may still run.
        <button type="button" onClick={() => void prepare({ action: "set-all-enabled", scope: toggleScope, enabled: true })}
          className="ml-auto shrink-0 rounded-control border border-border px-3 py-1.5 text-xs text-text-muted active:scale-[0.97]">Enable here</button>
      </Banner> : <div className="mb-4 flex items-center justify-between gap-3 rounded-panel border border-border-subtle bg-bg-raised px-3 py-2.5">
        <div className="min-w-0"><div className="text-xs font-medium text-text">Hook execution enabled</div>
          <div className="mt-0.5 text-[11px] text-text-faint">Disable all non-managed hooks at this scope without deleting definitions.</div></div>
        <button type="button" onClick={() => void prepare({ action: "set-all-enabled", scope: toggleScope, enabled: false })}
          className="touch-control flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-border px-3 text-xs text-text-muted active:scale-[0.97]"><Power size={13} /> Disable all</button>
      </div>}
      {hooks.isLoading ? <Message>Loading hooks…</Message> : hooks.isError ? <Message danger>Could not load hooks.</Message>
        : filtered.length === 0 ? <Message>{query ? "No hooks match this search." : "No hook handlers exist in this scope yet."}</Message>
        : <div className="space-y-4">{sections.map(([event, items]) => <section key={event} className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
          <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-3">
            <ShieldAlert size={14} className="text-text-faint" /><span className="text-ui font-medium text-text">{event}</span>
            <span className="text-xs tabular-nums text-text-faint">{items.length}</span>
          </div>
          <div className="grid min-h-[30px] grid-cols-[32px_minmax(150px,1.3fr)_minmax(120px,0.8fr)_100px] items-center border-b border-border-subtle bg-bg-app/30 px-3 text-xs text-text-faint max-[650px]:grid-cols-[28px_minmax(0,1fr)_80px]">
            <span /><span>Handler</span><span className="max-[650px]:hidden">Matcher</span><span>Source</span>
          </div>
          {items.map((item) => <button key={item.id} type="button" onClick={() => setSelectedId((current) => current === item.id ? null : item.id)}
            className={`grid min-h-12 w-full grid-cols-[32px_minmax(150px,1.3fr)_minmax(120px,0.8fr)_100px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[650px]:grid-cols-[28px_minmax(0,1fr)_80px] ${selectedId === item.id ? "bg-bg-active" : ""}`}>
            <span className={item.issues.length ? "text-warn" : "text-text-faint"}>{item.issues.length ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}</span>
            <span className="min-w-0 overflow-hidden pr-3"><span className="block truncate text-ui font-medium text-text">{item.handler.type}</span>
              <span className="block truncate font-mono text-[11px] text-text-faint">{summary(item)}</span></span>
            <span className="min-w-0 truncate pr-3 font-mono text-[11px] text-text-faint max-[650px]:hidden">{item.matcher || "*"}</span>
            <span className="truncate text-xs text-text-faint">{item.source.label}</span>
          </button>)}
        </section>)}</div>}
    </main>
    {selected && !panelCollapsed ? <HookPanel item={selected} onClose={() => setSelectedId(null)}
      onEdit={() => { setEditing(selected); setEditorOpen(true); }}
      onDelete={selected.operationTarget ? () => void prepare({
        action: "delete", scope: selected.operationTarget!.scope, event: selected.event,
        groupIndex: selected.operationTarget!.groupIndex, handlerIndex: selected.operationTarget!.handlerIndex,
      }) : undefined} /> : null}
    <HookEditorModal open={editorOpen} initial={editing} onClose={() => { setEditorOpen(false); setEditing(undefined); }} />
    {preview ? <ReviewOverlay><SettingsReview preview={preview} busy={previewBusy} error={previewError}
      onBack={() => { setPreview(null); setPreviewError(null); }} onApply={() => void applyPreview()} /></ReviewOverlay> : null}
    {!preview && previewError ? <div role="alert" className="fixed bottom-10 left-1/2 z-[var(--z-toast)] -translate-x-1/2 rounded-panel border border-danger/30 bg-bg-raised px-4 py-2.5 text-xs text-danger shadow-[var(--shadow-medium)]">{previewError}</div> : null}
  </>;
}

function HookPanel({ item, onClose, onEdit, onDelete }: {
  item: HookListItem; onClose: () => void; onEdit: () => void; onDelete?: () => void;
}) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-4">
        <ShieldAlert size={14} className="text-text-faint" /><span className="min-w-0 flex-1 truncate font-medium text-text">{item.event}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><X size={14} /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PanelSection title="Handler">
          <KeyValue label="Type" value={item.handler.type} mono /><KeyValue label="Matcher" value={item.matcher || "*"} mono />
          <KeyValue label="Value" value={summary(item)} mono />
          {item.handler.if ? <KeyValue label="If" value={item.handler.if} mono /> : null}
          {item.handler.timeout ? <KeyValue label="Timeout" value={`${item.handler.timeout}s`} /> : null}
          {item.handler.headerNames?.length ? <KeyValue label="Headers" value={`${item.handler.headerNames.join(", ")} · values hidden`} mono /> : null}
        </PanelSection>
        <PanelSection title="Lifecycle"><KeyValue label="Source" value={item.source.label} />
          <KeyValue label="Effect" value={item.effect === "live" ? "Applies live" : "Reload plugins"} />
          {item.source.path ? <KeyValue label="Path" value={item.source.path} mono /> : null}
        </PanelSection>
        {item.issues.length ? <PanelSection title="Findings">{item.issues.map((issue) => <div key={issue} className="mb-2 rounded-control border border-warn/30 px-3 py-2 text-xs leading-5 text-warn">{issue}</div>)}</PanelSection> : null}
        <PanelSection title="Management">
          {item.editable ? <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onEdit} className="touch-control flex h-10 items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted active:scale-[0.97]"><Pencil size={13} /> Edit</button>
            <button type="button" onClick={onDelete} className="touch-control flex h-10 items-center justify-center gap-2 rounded-control border border-danger/30 text-xs text-danger active:scale-[0.97]"><Trash2 size={13} /> Remove</button>
          </div> : <div className="rounded-control border border-border-subtle px-3 py-2 text-[11px] leading-4 text-text-faint">Plugin hook files are read-only here. Disable or update the owning plugin.</div>}
        </PanelSection>
      </div>
    </aside>
  </div>;
}

function ReviewOverlay({ children }: { children: ReactNode }) {
  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4">
    <div role="dialog" aria-modal="true" className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(720px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">{children}</div>
  </div>;
}

function summary(item: HookListItem) {
  return item.handler.command ?? item.handler.prompt ?? item.handler.url ??
    ([item.handler.server, item.handler.tool].filter(Boolean).join(" / ") || "Configured handler");
}

function Banner({ title, children }: { title: string; children: ReactNode; warning?: boolean }) {
  return <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-warn/30 bg-bg-raised px-3 py-2.5 text-xs leading-5 text-warn">
    <AlertTriangle size={15} className="mt-0.5 shrink-0" /><div className="min-w-0"><b className="font-medium">{title}</b><div className="text-text-faint">{children}</div></div>
  </div>;
}
function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>;
}
function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="border-b border-border-subtle px-4 py-4"><h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">{title}</h3>{children}</section>;
}
function KeyValue({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return <div className="flex min-h-7 items-start gap-4 text-xs"><span className="w-20 shrink-0 text-text-faint">{label}</span><span className={`min-w-0 flex-1 break-words text-text-muted ${mono ? "font-mono text-[11px]" : ""}`}>{value}</span></div>;
}

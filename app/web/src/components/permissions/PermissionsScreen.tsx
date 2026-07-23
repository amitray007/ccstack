import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { usePermissions } from "../../hooks/usePermissions";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import {
  applyPermissionOperation,
  previewPermissionOperation,
  type PermissionMode,
  type PermissionMutationOperation,
  type PermissionRuleItem,
} from "../../lib/permissions-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { SettingsReview } from "../settings/SettingsReview";
import { PanelSash } from "../skills/PanelSash";
import { PermissionEditorModal } from "./PermissionEditorModal";

const BUCKETS = [
  { key: "deny", label: "Deny", description: "Always blocks; nothing in another scope can override it.", tone: "text-danger" },
  { key: "ask", label: "Ask", description: "Always prompts; unresolved in Dont Ask mode becomes denied.", tone: "text-warn" },
  { key: "allow", label: "Allow", description: "Runs silently unless trust, Auto mode, or protected paths make it inert.", tone: "text-text" },
] as const;
const MODES: PermissionMode[] = ["default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions"];

export function PermissionsScreen({ onSelectionChange, panelCollapsed = false, onNavigate }: {
  onSelectionChange: (selected: boolean) => void; panelCollapsed?: boolean; onNavigate: (label: string) => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const permissions = usePermissions();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<PermissionRuleItem | undefined>();
  const [preview, setPreview] = useState<SettingsMutationPreview<PermissionMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = useMemo(() => permissions.data?.rules ?? [], [permissions.data]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? all.filter((item) => `${item.bucket} ${item.rule} ${item.sourceLabel}`.toLowerCase().includes(needle)) : all;
  }, [all, query]);
  const selected = all.find((item) => item.id === selectedId) ?? null;
  useEffect(() => onSelectionChange(selectedId !== null), [onSelectionChange, selectedId]);

  async function prepare(operation: PermissionMutationOperation) {
    setBusy(true); setError(null);
    try { setPreview(await previewPermissionOperation(operation, projectDir)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not prepare this permission change."); }
    finally { setBusy(false); }
  }
  async function applyPreview() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      await applyPermissionOperation(preview, projectDir);
      await queryClient.invalidateQueries({ queryKey: ["permissions"] });
      setPreview(null); setSelectedId(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not apply this permission change."); }
    finally { setBusy(false); }
  }
  const modeScope = scope.kind === "project" ? "project" : "user";

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="Permissions" counts={{ Permissions: all.length }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Permissions</h1>
          {permissions.data ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} rules</span> : null}</div>
        <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-2">
          <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <div className="skills-search touch-control flex h-8 w-[240px] min-w-0 items-center rounded-control border border-border bg-bg-raised px-2.5">
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search rules…"
              className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" /></div>
          <button type="button" onClick={() => { setEditing(undefined); setEditorOpen(true); }}
            className="touch-control flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97]"><Plus size={14} /> Add rule</button>
        </div>
      </div>
      <p className="mb-4 mt-0.5 text-xs text-text-faint">Rules merge across scopes and apply live. Resolution is always Deny → Ask → Allow → mode default.</p>
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_240px] gap-3 max-[620px]:grid-cols-1">
        <div className={`rounded-panel border px-3 py-3 ${permissions.data?.trusted === false ? "border-warn/30 bg-bg-raised" : "border-border-subtle bg-bg-raised"}`}>
          <div className="flex items-center gap-2 text-xs font-medium leading-4 text-text"><ShieldCheck size={14} /> Workspace trust
            <span className={`ml-auto text-[11px] ${permissions.data?.trusted === false ? "text-warn" : "text-text-faint"}`}>
              {scope.kind === "user" ? "Not applicable" : permissions.data?.trusted === true ? "Accepted" : permissions.data?.trusted === false ? "Not accepted" : "Unknown"}
            </span></div>
          <div className="mt-1.5 text-[11px] leading-[18px] text-text-faint">{scope.kind === "project" ? "Trust gates project Allow rules and additional directories; Ask and Deny still apply." : "Global rules apply to every project and are not workspace-trust gated."}</div>
        </div>
        <label className="rounded-panel border border-border-subtle bg-bg-raised px-3 py-3">
          <span className="mb-1.5 block text-[11px] leading-4 text-text-faint">Configured mode · {permissions.data?.modeSource ?? "default"}</span>
          <span className="relative block">
            <select value={permissions.data?.mode ?? "default"} onChange={(event) => void prepare({ action: "set-mode", scope: modeScope, mode: event.target.value as PermissionMode })}
              className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-xs text-text focus:border-border-strong focus:outline-none">
              {MODES.filter((mode) => scope.kind === "user" || mode !== "auto").map((mode) => <option key={mode}>{mode}</option>)}
            </select>
            <ChevronDown aria-hidden="true" size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
          </span>
        </label>
      </div>
      {permissions.data?.issues.map((issue) => <div key={issue} className="mb-3 flex items-start gap-2 rounded-panel border border-warn/30 px-3 py-2 text-xs leading-5 text-warn"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{issue}</div>)}
      {permissions.isLoading ? <Message>Loading permissions…</Message> : permissions.isError ? <Message danger>Could not load permissions.</Message>
        : <div className="space-y-4">{BUCKETS.map((bucket) => {
          const items = filtered.filter((item) => item.bucket === bucket.key);
          return <section key={bucket.key} className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
            <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-3">
              <span className={`text-ui font-medium ${bucket.tone}`}>{bucket.label}</span><span className="text-xs text-text-faint">{items.length}</span>
              <span className="ml-2 truncate text-[11px] text-text-faint max-[580px]:hidden">{bucket.description}</span>
            </div>
            {items.length === 0 ? <div className="px-4 py-5 text-center text-xs text-text-faint">No {bucket.label.toLowerCase()} rules in this view.</div>
              : items.map((item) => <button key={item.id} type="button" onClick={() => setSelectedId((current) => current === item.id ? null : item.id)}
                className={`grid min-h-12 w-full grid-cols-[28px_minmax(0,1fr)_110px_74px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[600px]:grid-cols-[28px_minmax(0,1fr)_74px] ${selectedId === item.id ? "bg-bg-active" : ""}`}>
                <span className={item.active && !item.issues.length ? "text-text-faint" : "text-warn"}>{item.active && !item.issues.length ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}</span>
                <span className="min-w-0 truncate pr-3 font-mono text-xs text-text">{item.rule}</span>
                <span className="truncate text-xs text-text-faint max-[600px]:hidden">{item.sourceLabel}</span>
                <span className={`text-[11px] ${item.active ? "text-text-faint" : "text-warn"}`}>{item.active ? "Active" : "Inert"}</span>
              </button>)}
          </section>;
        })}</div>}
    </main>
    {selected && !panelCollapsed ? <PermissionPanel item={selected} onClose={() => setSelectedId(null)}
      onEdit={() => { setEditing(selected); setEditorOpen(true); }}
      onDelete={selected.operationTarget ? () => void prepare({ action: "delete", scope: selected.operationTarget!.scope, bucket: selected.bucket, index: selected.operationTarget!.index }) : undefined} /> : null}
    <PermissionEditorModal open={editorOpen} initial={editing} onClose={() => { setEditorOpen(false); setEditing(undefined); }} />
    {preview ? <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"><div role="dialog" aria-modal="true"
      className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(720px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <SettingsReview preview={preview} busy={busy} error={error} onBack={() => { setPreview(null); setError(null); }} onApply={() => void applyPreview()} />
    </div></div> : null}
    {!preview && error ? <div role="alert" className="fixed bottom-10 left-1/2 z-[var(--z-toast)] -translate-x-1/2 rounded-panel border border-danger/30 bg-bg-raised px-4 py-2.5 text-xs text-danger shadow-[var(--shadow-medium)]">{error}</div> : null}
  </>;
}

function PermissionPanel({ item, onClose, onEdit, onDelete }: { item: PermissionRuleItem; onClose: () => void; onEdit: () => void; onDelete?: () => void }) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-4"><ShieldCheck size={14} className="text-text-faint" />
        <span className="min-w-0 flex-1 truncate font-medium capitalize text-text">{item.bucket} rule</span>
        <button type="button" onClick={onClose} aria-label="Close" className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><X size={14} /></button></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PanelSection title="Rule"><code className="block break-all rounded-control border border-border-subtle bg-bg-app px-3 py-2 font-mono text-xs leading-5 text-text">{item.rule}</code></PanelSection>
        <PanelSection title="Resolution"><KeyValue label="Decision" value={item.bucket} /><KeyValue label="State" value={item.active ? "Active" : "Inert"} />
          {item.inactiveReason ? <div className="mt-2 rounded-control border border-warn/30 px-3 py-2 text-xs leading-5 text-warn">{item.inactiveReason}</div> : null}
        </PanelSection>
        <PanelSection title="Source"><KeyValue label="Scope" value={item.sourceLabel} /><KeyValue label="Provenance" value={item.source} mono />{item.path ? <KeyValue label="Path" value={item.path} mono /> : null}</PanelSection>
        {item.issues.length ? <PanelSection title="Findings">{item.issues.map((issue) => <div key={issue} className="mb-2 rounded-control border border-warn/30 px-3 py-2 text-xs leading-5 text-warn">{issue}</div>)}</PanelSection> : null}
        <PanelSection title="Management">{item.editable ? <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onEdit} className="touch-control flex h-10 items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted active:scale-[0.97]"><Pencil size={13} /> Edit</button>
          <button type="button" onClick={onDelete} className="touch-control flex h-10 items-center justify-center gap-2 rounded-control border border-danger/30 text-xs text-danger active:scale-[0.97]"><Trash2 size={13} /> Remove</button>
        </div> : <div className="text-xs text-text-faint">Managed rules are read-only.</div>}</PanelSection>
      </div>
    </aside>
  </div>;
}
function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) { return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>; }
function PanelSection({ title, children }: { title: string; children: ReactNode }) { return <section className="border-b border-border-subtle px-4 py-4"><h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">{title}</h3>{children}</section>; }
function KeyValue({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) { return <div className="flex min-h-7 items-start gap-4 text-xs"><span className="w-20 shrink-0 text-text-faint">{label}</span><span className={`min-w-0 flex-1 break-words text-text-muted ${mono ? "font-mono text-[11px]" : ""}`}>{value}</span></div>; }

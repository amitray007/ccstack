import { AlertTriangle, Cpu, Pencil, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useModel } from "../../hooks/useModel";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import type { ModelSettingItem } from "../../lib/model-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { PanelSash } from "../skills/PanelSash";
import { ModelEditorModal } from "./ModelEditorModal";

const ORDER = ["model", "effortLevel", "alwaysThinkingEnabled", "fastMode", "fallbackModel", "advisorModel", "availableModels", "modelOverrides"];

export function ModelScreen({ onSelectionChange, panelCollapsed = false, onNavigate }: {
  onSelectionChange: (selected: boolean) => void; panelCollapsed?: boolean; onNavigate: (label: string) => void;
}) {
  const model = useModel();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<ModelSettingItem | undefined>();
  const settings = useMemo(() => [...(model.data?.settings ?? [])].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key)), [model.data]);
  const selected = settings.find((item) => item.key === selectedKey) ?? null;
  useEffect(() => onSelectionChange(selectedKey !== null), [onSelectionChange, selectedKey]);
  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="Model" counts={{}} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Model</h1></div>
        <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
      </div>
      <p className="mb-4 mt-0.5 text-xs text-text-faint">Configured values only. Running session state and organization defaults are not computable from disk.</p>
      <div className="mb-4 rounded-panel border border-border-subtle bg-bg-raised px-3 py-2.5 text-xs leading-5 text-text-faint">
        <b className="font-medium text-text">Running model unknown</b><div>{model.data?.runningModelNote ?? "Loading model configuration…"}</div>
      </div>
      {model.data?.issues.map((issue) => <div key={issue} className="mb-3 flex items-start gap-2 rounded-panel border border-warn/30 px-3 py-2 text-xs leading-5 text-warn"><AlertTriangle size={14} className="mt-0.5" />{issue}</div>)}
      {model.isLoading ? <Message>Loading model settings…</Message> : model.isError ? <Message danger>Could not load model settings.</Message>
        : <section className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
          <div className="grid min-h-[30px] grid-cols-[minmax(150px,0.8fr)_minmax(180px,1.3fr)_120px_120px] items-center border-b border-border-subtle bg-bg-app/30 px-3 text-xs text-text-faint max-[680px]:grid-cols-[minmax(120px,0.8fr)_minmax(0,1.2fr)_92px]">
            <span>Setting</span><span>Configured value</span><span className="max-[680px]:hidden">Source</span><span>Effect</span></div>
          {settings.map((item) => <button key={item.key} type="button" onClick={() => setSelectedKey((current) => current === item.key ? null : item.key)}
            className={`grid min-h-14 w-full grid-cols-[minmax(150px,0.8fr)_minmax(180px,1.3fr)_120px_120px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[680px]:grid-cols-[minmax(120px,0.8fr)_minmax(0,1.2fr)_92px] ${selectedKey === item.key ? "bg-bg-active" : ""}`}>
            <span className="min-w-0 pr-3"><span className="block text-ui font-medium text-text">{label(item)}</span><span className="block truncate font-mono text-[10px] text-text-faint">{item.key}</span></span>
            <span className="min-w-0 truncate pr-3 font-mono text-xs text-text-muted">{displayValue(item.value)}</span>
            <span className="truncate text-xs text-text-faint max-[680px]:hidden">{sourceLabel(item)}</span>
            <span className="text-[11px] text-text-faint">{timingLabel(item)}</span>
          </button>)}
        </section>}
    </main>
    {selected && !panelCollapsed ? <ModelPanel item={selected} onClose={() => setSelectedKey(null)} onEdit={() => setEditing(selected)} /> : null}
    <ModelEditorModal open={Boolean(editing)} item={editing} onClose={() => setEditing(undefined)} />
  </>;
}

function ModelPanel({ item, onClose, onEdit }: { item: ModelSettingItem; onClose: () => void; onEdit: () => void }) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth} onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-4"><Cpu size={14} className="text-text-faint" />
        <span className="min-w-0 flex-1 truncate font-medium text-text">{label(item)}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><X size={14} /></button></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PanelSection title="Configured value"><pre className="overflow-x-auto whitespace-pre-wrap rounded-control border border-border-subtle bg-bg-app px-3 py-2 font-mono text-xs leading-5 text-text">{prettyValue(item.value)}</pre>
          <div className="mt-2 text-xs leading-5 text-text-faint">{item.note}</div></PanelSection>
        <PanelSection title="Sources">{item.sources.length ? item.sources.map((source) => <div key={source.source} className="mb-2 rounded-control border border-border-subtle px-3 py-2">
          <div className="flex items-center gap-2 text-xs"><span className="font-medium text-text">{source.sourceLabel}</span>{source.winner ? <span className="rounded border border-border px-1.5 py-0.5 text-[9px] uppercase text-text-faint">winner</span> : null}</div>
          <div className="mt-1 break-all font-mono text-[11px] text-text-faint">{displayValue(source.value)}</div>
        </div>) : <div className="text-xs text-text-faint">No settings file defines this key; Claude’s default applies.</div>}</PanelSection>
        <PanelSection title="Management"><button type="button" onClick={onEdit}
          className="touch-control flex h-10 w-full items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted active:scale-[0.97]"><Pencil size={13} /> Edit configured value</button></PanelSection>
      </div>
    </aside>
  </div>;
}
function label(item: ModelSettingItem) { return ({ model: "Primary model", fallbackModel: "Fallback chain", advisorModel: "Advisor model", effortLevel: "Effort level", alwaysThinkingEnabled: "Extended thinking", fastMode: "Fast mode", availableModels: "Available models", modelOverrides: "Model overrides" } as const)[item.key]; }
function displayValue(value: unknown) { if (value === undefined) return "Inherited / default"; if (Array.isArray(value)) return value.length ? value.join(" → ") : "Empty list"; if (typeof value === "object" && value) return `${Object.keys(value).length} mappings`; return String(value); }
function prettyValue(value: unknown) { return value === undefined ? "Inherited / Claude default" : typeof value === "string" ? value : JSON.stringify(value, null, 2); }
function sourceLabel(item: ModelSettingItem) { return item.winningSource ?? (item.sources.length ? "merged" : "Claude default"); }
function timingLabel(item: ModelSettingItem) { return item.timing === "live" ? "Applies live" : item.timing === "model-command" ? "/model or new" : "New session"; }
function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) { return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>; }
function PanelSection({ title, children }: { title: string; children: ReactNode }) { return <section className="border-b border-border-subtle px-4 py-4"><h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">{title}</h3>{children}</section>; }

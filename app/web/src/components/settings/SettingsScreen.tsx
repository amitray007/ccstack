import {
  AlertTriangle,
  ArrowUpRight,
  EyeOff,
  FileJson,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAppScope } from "../../contexts/ScopeContext";
import { usePanelWidth, shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";
import { usePermissions } from "../../hooks/usePermissions";
import { useSettings } from "../../hooks/useSettings";
import type {
  SettingsEffect,
  SettingsInventory,
  SettingsListItem,
  SettingsSourceValue,
} from "../../lib/settings-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { PanelSash } from "../skills/PanelSash";
import { SandboxSafetyCard, SandboxSafetyModal } from "./SandboxSafety";
import { SettingsEditorModal, type SettingsEditorIntent } from "./SettingsEditorModal";

export function SettingsScreen({ onSelectionChange, panelCollapsed = false, onNavigate }: {
  onSelectionChange: (selected: boolean) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
}) {
  const settings = useSettings();
  const permissions = usePermissions();
  const { scope } = useAppScope();
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editor, setEditor] = useState<SettingsEditorIntent | null>(null);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const rows = useMemo(() => settings.data?.settings ?? [], [settings.data?.settings]);
  const selected = rows.find((item) => item.key === selectedKey) ?? null;
  const groups = useMemo(() => groupSettings(rows, query), [query, rows]);

  useEffect(() => onSelectionChange(selected !== null), [onSelectionChange, selected]);
  useEffect(() => {
    if (selectedKey && !rows.some((item) => item.key === selectedKey)) setSelectedKey(null);
  }, [rows, selectedKey]);

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CompactNav activeLabel="Settings" counts={{}} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Settings</h1>
          <span className="text-xs text-text-faint">{settings.data?.configuredCount ?? 0} configured</span>
        </div>
        <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
      </div>
      <p className="mb-4 mt-0.5 text-xs leading-5 text-text-faint">
        {scope.kind === "project"
          ? "Project and Local opinions only. Effective values still account for inherited Global and managed settings."
          : "Global settings and managed policy. Each change updates one key and is reviewed before it is written."}
      </p>

      <div className="mb-3 flex items-center gap-3 max-[620px]:items-stretch">
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control border border-border bg-bg-raised px-3 focus-within:border-border-strong">
          <Search size={14} className="shrink-0 text-text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search configured settings…"
            aria-label="Search configured settings"
            className="min-w-0 flex-1 bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none"
          />
          <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-text-faint max-[620px]:hidden">/</span>
        </div>
        <button
          type="button"
          onClick={() => setEditor({ mode: "add" })}
          className="touch-control flex h-9 shrink-0 items-center gap-1.5 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97]"
        >
          <Plus size={14} /> <span className="max-[460px]:hidden">Add setting</span>
        </button>
      </div>

      {settings.data ? <SandboxSafetyCard
        inventory={settings.data}
        permissions={permissions.data}
        onConfigure={() => setSandboxOpen(true)}
        onOpenPermissions={() => onNavigate("Permissions")}
      /> : null}
      {settings.data ? <FileSummary inventory={settings.data} /> : null}
      {settings.data?.issues.map((issue) => <div
        key={issue}
        className="mb-3 flex items-start gap-2 rounded-panel border border-danger/30 px-3 py-2.5 text-xs leading-5 text-danger"
      >
        <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {issue}
      </div>)}

      {settings.isLoading ? <Message>Loading settings…</Message>
        : settings.isError ? <Message danger>Could not load settings.</Message>
        : groups.length === 0 ? <Message>
          {query ? "No configured settings match this search." : "No settings are configured at this scope yet."}
        </Message>
        : <div className="space-y-3">
          {groups.map(([category, items]) => <SettingsTable
            key={category}
            category={category}
            items={items}
            view={settings.data?.view ?? "user"}
            selectedKey={selectedKey}
            onSelect={(key) => setSelectedKey((current) => current === key ? null : key)}
          />)}
        </div>}
    </main>

    {selected && !panelCollapsed ? <SettingsPanel
      item={selected}
      view={settings.data?.view ?? "user"}
      onClose={() => setSelectedKey(null)}
      onNavigate={onNavigate}
      onEdit={(source) => setEditor({ mode: "edit", item: selected, source })}
      onRemove={(source) => setEditor({ mode: "remove", item: selected, source })}
    /> : null}

    <SettingsEditorModal
      intent={editor}
      catalog={settings.data?.catalog ?? []}
      configured={settings.data?.settings ?? []}
      onClose={() => setEditor(null)}
    />
    {settings.data ? <SandboxSafetyModal
      open={sandboxOpen}
      inventory={settings.data}
      permissions={permissions.data}
      onClose={() => setSandboxOpen(false)}
    /> : null}
  </>;
}

function FileSummary({ inventory }: { inventory: SettingsInventory }) {
  return <div className={`mb-4 grid gap-2 ${inventory.files.length > 1 ? "grid-cols-2 max-[560px]:grid-cols-1" : "grid-cols-1"}`}>
    {inventory.files.map((file) => <div key={file.source}
      className={`min-w-0 rounded-control border px-3 py-2 ${
        file.parseError ? "border-danger/30" : "border-border-subtle"
      }`}>
      <div className="flex items-center gap-2">
        <FileJson size={13} className={file.parseError ? "text-danger" : "text-text-faint"} />
        <span className="text-xs font-medium text-text-muted">{file.label}</span>
        <span className="ml-auto text-[11px] text-text-faint">
          {file.exists ? `${file.configuredKeys} keys` : "Not created"}
        </span>
      </div>
      <div className="mt-1 truncate font-mono text-[10px] text-text-faint" title={file.path}>{file.path}</div>
    </div>)}
  </div>;
}

function SettingsTable({ category, items, view, selectedKey, onSelect }: {
  category: string;
  items: SettingsListItem[];
  view: "user" | "project";
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  return <section className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
    <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-3.5">
      <span className="text-ui font-medium text-text">{category}</span>
      <span className="text-xs text-text-faint">{items.length}</span>
    </div>
    <div className="grid min-h-[30px] grid-cols-[minmax(210px,1.3fr)_minmax(150px,0.9fr)_90px_112px] items-center border-b border-border-subtle bg-bg-app/30 px-3 text-xs text-text-faint max-[760px]:grid-cols-[minmax(180px,1.2fr)_minmax(120px,0.8fr)_100px] max-[520px]:grid-cols-[minmax(150px,1fr)_100px]">
      <span>Setting</span>
      <span className="max-[520px]:hidden">Value</span>
      <span className="max-[760px]:hidden">Scope</span>
      <span>Effect</span>
    </div>
    {items.map((item) => <button
      key={item.key}
      type="button"
      onClick={() => onSelect(item.key)}
      className={`grid min-h-[58px] w-full grid-cols-[minmax(210px,1.3fr)_minmax(150px,0.9fr)_90px_112px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[760px]:grid-cols-[minmax(180px,1.2fr)_minmax(120px,0.8fr)_100px] max-[520px]:grid-cols-[minmax(150px,1fr)_100px] ${
        selectedKey === item.key ? "bg-bg-active" : ""
      }`}
    >
      <span className="min-w-0 pr-4">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-ui font-medium text-text">{item.label}</span>
          {item.valueHidden ? <EyeOff size={12} className="shrink-0 text-text-faint" /> : null}
          {item.issues.length ? <AlertTriangle size={12} className="shrink-0 text-warn" /> : null}
        </span>
        <span className="mt-0.5 block truncate text-[11px] leading-4 text-text-faint">{item.description}</span>
      </span>
      <span className="min-w-0 truncate pr-4 font-mono text-[11px] text-text-muted max-[520px]:hidden">
        {displayValue(item.value, item.valueHidden)}
      </span>
      <span className="truncate text-xs text-text-faint max-[760px]:hidden">{scopeSummary(item, view)}</span>
      <span className="text-[11px] leading-4 text-text-faint">{effectLabel(item.effect)}</span>
    </button>)}
  </section>;
}

function SettingsPanel({ item, view, onClose, onNavigate, onEdit, onRemove }: {
  item: SettingsListItem;
  view: "user" | "project";
  onClose: () => void;
  onNavigate: (label: string) => void;
  onEdit: (source: SettingsSourceValue) => void;
  onRemove: (source: SettingsSourceValue) => void;
}) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const selectedSources = item.sources.filter((source) =>
    view === "user" ? source.scope === "user" : source.scope === "project" || source.scope === "local"
  );

  return <div
    className={overlay
      ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app"
      : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}
  >
    {fullscreen ? null : <PanelSash
      value={panel.width}
      min={panel.MIN_WIDTH}
      max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag}
      isDragging={panel.isDragging}
      onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy}
      onResizeTo={panel.setPanelWidth}
    />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-4">
        <Settings2 size={14} className="shrink-0 text-text-faint" />
        <span className="min-w-0 flex-1 truncate font-medium text-text">{item.label}</span>
        <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[9px] text-text-faint">{item.key}</span>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]">
          <X size={14} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PanelSection title="Configured value">
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-control border border-border-subtle bg-bg-app px-3 py-2.5 font-mono text-xs leading-5 text-text">
            {prettyValue(item.value, item.valueHidden)}
          </pre>
          <p className="mt-2 text-xs leading-5 text-text-faint">{item.description}</p>
        </PanelSection>

        {item.issues.length ? <PanelSection title="Attention">
          {item.issues.map((issue) => <div key={issue} className="mb-2 flex items-start gap-2 rounded-control border border-warn/30 px-3 py-2 text-xs leading-5 text-warn last:mb-0">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {issue}
          </div>)}
        </PanelSection> : null}

        <PanelSection title="Resolution">
          <KeyValue label="Category" value={item.category} />
          <KeyValue label="Merge" value={mergeLabel(item.mergeClass)} />
          <KeyValue label="Effect" value={effectLabel(item.effect)} />
          <KeyValue label="Contributors" value={item.contributingSources.length
            ? item.contributingSources.map(sourceName).join(" → ")
            : "None"} />
        </PanelSection>

        <PanelSection title="Sources">
          {item.sources.map((source) => <div key={source.source} className="mb-2 overflow-hidden rounded-control border border-border-subtle last:mb-0">
            <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
              <span className="text-xs font-medium text-text-muted">{source.label}</span>
              {source.effective ? <span className="rounded border border-border px-1.5 py-0.5 text-[9px] uppercase text-text-faint">effective</span> : null}
            </div>
            <div className="px-3 py-2">
              <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-text-faint">{prettyValue(source.value, item.valueHidden)}</pre>
              <div className="mt-1.5 break-all font-mono text-[10px] leading-4 text-text-faint">{source.path}</div>
            </div>
          </div>)}
        </PanelSection>

        <PanelSection title="Management">
          {item.dedicatedSurface ? <button
            type="button"
            onClick={() => onNavigate(item.dedicatedSurface!)}
            className="touch-control mb-2 flex h-10 w-full items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97]"
          >
            Open {item.dedicatedSurface} <ArrowUpRight size={13} />
          </button> : null}
          {selectedSources.map((source) => <div key={source.source} className="mb-2 grid grid-cols-[1fr_auto] gap-2 last:mb-0">
            <button
              type="button"
              disabled={item.valueHidden}
              onClick={() => onEdit(source)}
              title={item.valueHidden ? "Hidden values are not sent to the browser." : undefined}
              className="touch-control flex h-10 items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:opacity-50"
            >
              <Pencil size={13} /> Edit {source.label}
            </button>
            <button
              type="button"
              onClick={() => onRemove(source)}
              aria-label={`Remove ${source.label} value`}
              className="touch-control flex h-10 w-10 items-center justify-center rounded-control border border-border text-text-faint hover:border-danger/50 hover:text-danger active:scale-[0.97]"
            >
              <Trash2 size={13} />
            </button>
          </div>)}
          {selectedSources.length === 0 ? <div className="text-xs leading-5 text-text-faint">
            This value is inherited. Add a setting at the selected scope to override it.
          </div> : null}
        </PanelSection>
      </div>
    </aside>
  </div>;
}

function groupSettings(items: SettingsListItem[], query: string) {
  const normalized = query.trim().toLowerCase();
  const groups = new Map<string, SettingsListItem[]>();
  for (const item of items) {
    if (normalized && !`${item.key} ${item.label} ${item.description} ${item.category}`
      .toLowerCase().includes(normalized)) continue;
    const values = groups.get(item.category) ?? [];
    values.push(item);
    groups.set(item.category, values);
  }
  return [...groups.entries()];
}

function displayValue(value: unknown, hidden: boolean) {
  if (hidden) return "Configured · hidden";
  if (value === undefined) return "Inherited / default";
  if (typeof value === "boolean") return value ? "Enabled" : "Disabled";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? "item" : "items"}`;
  if (value && typeof value === "object") {
    const count = Object.keys(value).length;
    return `${count} ${count === 1 ? "field" : "fields"}`;
  }
  return String(value);
}

function prettyValue(value: unknown, hidden: boolean) {
  if (hidden) return "Values hidden · edit at source";
  if (value === undefined) return "Inherited / Claude default";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

function scopeSummary(item: SettingsListItem, view: "user" | "project") {
  const labels = item.sources
    .filter((source) => view === "user"
      ? source.scope === "user"
      : source.scope === "project" || source.scope === "local")
    .map((source) => source.label);
  return [...new Set(labels)].join(" + ");
}

function effectLabel(effect: SettingsEffect | undefined) {
  if (!effect) return "Unknown";
  return {
    live: "Applies live",
    "reload-plugins": "Reload plugins",
    "model-command": "/model or new",
    clear: "/clear",
    "new-session": "New session",
    startup: "Next startup",
    "next-worktree": "Next worktree",
    none: "No runtime effect",
    unknown: "Unknown",
  }[effect];
}

function mergeLabel(mergeClass: string) {
  return {
    "scalar-override": "Highest scope wins",
    "array-concat-dedupe": "Merge and deduplicate",
    "open-map-deep-merge": "Merge entries by key",
    "object-deep-merge": "Deep merge object",
    "hooks-union": "Union hook handlers",
  }[mergeClass] ?? mergeClass;
}

function sourceName(source: string) {
  return {
    policySettings: "Managed",
    flagSettings: "Session",
    localSettings: "Local",
    projectSettings: "Project",
    userSettings: "Global",
  }[source] ?? source;
}

function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center text-ui ${
    danger ? "text-danger" : "text-text-faint"
  }`}>{children}</div>;
}

function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="border-b border-border-subtle px-4 py-4">
    <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">{title}</h3>
    {children}
  </section>;
}

function KeyValue({ label, value }: { label: string; value: string }) {
  return <div className="grid grid-cols-[100px_minmax(0,1fr)] gap-3 border-b border-border-subtle py-2 text-xs last:border-b-0">
    <span className="text-text-faint">{label}</span>
    <span className="min-w-0 break-words text-text-muted">{value}</span>
  </div>;
}

import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Copy,
  FolderGit2,
  Pencil,
  Plus,
  Search,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAppScope } from "../../contexts/ScopeContext";
import { useMarketplaces } from "../../hooks/useMarketplaces";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import type {
  MarketplaceDeclaration,
  MarketplaceItem,
} from "../../lib/marketplaces-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { PanelSash } from "../skills/PanelSash";
import {
  MarketplaceEditorModal,
  type MarketplaceEditorIntent,
} from "./MarketplaceEditorModal";

export function MarketplacesScreen({ onSelectionChange, panelCollapsed = false, onNavigate }: {
  onSelectionChange: (selected: boolean) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
}) {
  const { scope } = useAppScope();
  const inventory = useMarketplaces();
  const [query, setQuery] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [editor, setEditor] = useState<MarketplaceEditorIntent | null>(null);
  const rows = useMemo(() => inventory.data?.marketplaces ?? [], [inventory.data?.marketplaces]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((item) =>
      `${item.name} ${item.sourceLabel} ${item.catalogDescription ?? ""}`
        .toLowerCase().includes(needle));
  }, [query, rows]);
  const selected = rows.find((item) => item.name === selectedName) ?? null;

  useEffect(() => onSelectionChange(selected !== null), [onSelectionChange, selected]);
  useEffect(() => {
    if (selectedName && !rows.some((item) => item.name === selectedName)) setSelectedName(null);
  }, [rows, selectedName]);

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CompactNav activeLabel="Marketplaces" counts={{}} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Marketplaces</h1>
          <span className="text-xs text-text-faint">
            {scope.kind === "user"
              ? `${inventory.data?.registeredCount ?? 0} registered`
              : `${inventory.data?.declaredCount ?? 0} declared`}
          </span>
        </div>
        <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
      </div>
      <p className="mb-4 mt-0.5 text-xs leading-5 text-text-faint">
        {scope.kind === "project"
          ? "Project and Local declarations only. Registration and catalog clones remain shared user-level runtime state."
          : "Catalog declarations joined with Claude Code's registered clones. Runtime files are inspected but never edited directly."}
      </p>

      <div className="mb-4 flex items-center gap-3 max-[620px]:items-stretch">
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control border border-border bg-bg-raised px-3 focus-within:border-border-strong">
          <Search size={14} className="shrink-0 text-text-faint" />
          <input value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder="Search marketplaces…" aria-label="Search marketplaces"
            className="min-w-0 flex-1 bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" />
          <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-text-faint max-[620px]:hidden">/</span>
        </div>
        <button type="button" aria-label="Add marketplace" onClick={() => setEditor({ mode: "add" })}
          className="touch-control flex h-9 shrink-0 items-center gap-1.5 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97]">
          <Plus size={14} /> <span className="max-[460px]:hidden">Add marketplace</span>
        </button>
      </div>

      {inventory.data?.seedDirectory ? <Notice>
        Claude is using a plugin seed directory. Matching seeded registrations are read-only and may replace user state at startup.
      </Notice> : null}
      {inventory.data?.issues.map((issue) => <Notice key={issue} danger>{issue}</Notice>)}

      {inventory.isLoading ? <Message>Loading marketplaces…</Message>
        : inventory.isError ? <Message danger>Could not load marketplaces.</Message>
        : filtered.length === 0 ? <Message>
          {query ? "No marketplaces match this search."
            : scope.kind === "project"
              ? "No marketplace declarations exist for this project yet."
              : "No marketplace registrations or declarations were found."}
        </Message>
        : <MarketplaceTable rows={filtered} selectedName={selectedName}
          onSelect={(name) => setSelectedName((current) => current === name ? null : name)} />}
    </main>

    {selected && !panelCollapsed ? <MarketplacePanel
      item={selected}
      view={inventory.data?.view ?? "user"}
      onClose={() => setSelectedName(null)}
      onEdit={(declaration) => setEditor({ mode: "edit", item: selected, declaration })}
      onRemove={(declaration) => setEditor({ mode: "remove", item: selected, declaration })}
    /> : null}
    <MarketplaceEditorModal intent={editor} onClose={() => setEditor(null)} />
  </>;
}

function MarketplaceTable({ rows, selectedName, onSelect }: {
  rows: MarketplaceItem[];
  selectedName: string | null;
  onSelect: (name: string) => void;
}) {
  return <section className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
    <div className="grid min-h-[34px] grid-cols-[minmax(240px,1.4fr)_minmax(180px,1fr)_100px_110px] items-center border-b border-border-subtle bg-bg-app/30 px-3 text-xs text-text-faint max-[760px]:grid-cols-[minmax(210px,1.3fr)_minmax(150px,0.9fr)_100px] max-[520px]:grid-cols-[minmax(170px,1fr)_100px]">
      <span>Marketplace</span>
      <span className="max-[520px]:hidden">Source</span>
      <span className="max-[760px]:hidden">Plugins</span>
      <span>Status</span>
    </div>
    {rows.map((item) => <button key={item.name} type="button"
      onClick={() => onSelect(item.name)}
      className={`grid min-h-[62px] w-full grid-cols-[minmax(240px,1.4fr)_minmax(180px,1fr)_100px_110px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[760px]:grid-cols-[minmax(210px,1.3fr)_minmax(150px,0.9fr)_100px] max-[520px]:grid-cols-[minmax(170px,1fr)_100px] ${
        selectedName === item.name ? "bg-bg-active" : ""
      }`}>
      <span className="min-w-0 pr-5">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-ui font-medium text-text">{item.name}</span>
          {item.issues.length ? <AlertTriangle size={12} className="shrink-0 text-warn" /> : null}
        </span>
        <span className="mt-0.5 block truncate text-[11px] leading-4 text-text-faint">
          {item.catalogDescription ?? (item.declared ? "Declared plugin catalog" : "Claude runtime registration")}
        </span>
      </span>
      <span className="min-w-0 truncate pr-5 font-mono text-[11px] text-text-muted max-[520px]:hidden">
        {item.sourceLabel}
      </span>
      <span className="text-xs tabular-nums text-text-faint max-[760px]:hidden">
        {item.pluginCount}{item.installedPluginCount ? ` · ${item.installedPluginCount} installed` : ""}
      </span>
      <State item={item} />
    </button>)}
  </section>;
}

function State({ item }: { item: MarketplaceItem }) {
  if (item.seedManaged) return <span className="text-[11px] text-text-faint">Seed managed</span>;
  if (item.sourceDrift) return <span className="text-[11px] text-warn">Source drift</span>;
  if (item.registered && item.declared) return <span className="flex items-center gap-1.5 text-[11px] text-text-muted">
    <CheckCircle2 size={12} /> Registered
  </span>;
  if (item.registered) return <span className="text-[11px] text-text-faint">Runtime only</span>;
  return <span className="text-[11px] text-warn">Needs reload</span>;
}

function MarketplacePanel({ item, view, onClose, onEdit, onRemove }: {
  item: MarketplaceItem;
  view: "user" | "project";
  onClose: () => void;
  onEdit: (declaration: MarketplaceDeclaration) => void;
  onRemove: (declaration: MarketplaceDeclaration) => void;
}) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const editableDeclarations = item.declarations.filter((declaration) =>
    declaration.editable
    && (view === "user"
      ? declaration.scope === "user"
      : declaration.scope === "project" || declaration.scope === "local"));

  return <div className={overlay
    ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app"
    : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging}
      onDoubleClick={panel.resetWidth} onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-4">
        <Store size={14} className="shrink-0 text-text-faint" />
        <span className="min-w-0 flex-1 truncate font-medium text-text">{item.name}</span>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]">
          <X size={14} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PanelSection title="Catalog">
          {item.catalogDescription ? <p className="mb-3 text-xs leading-5 text-text-muted">{item.catalogDescription}</p> : null}
          <KeyValue label="Source" value={item.sourceLabel} />
          <KeyValue label="Registered" value={item.registered ? "Yes · user runtime" : "No"} />
          <KeyValue label="Declared" value={item.declared ? item.declarations.map((entry) => entry.label).join(" + ") : "No"} />
          <KeyValue label="Plugins" value={`${item.pluginCount} listed · ${item.installedPluginCount} installed`} />
          {item.catalogVersion ? <KeyValue label="Version" value={item.catalogVersion} /> : null}
          {item.lastUpdated ? <KeyValue label="Updated" value={formatDate(item.lastUpdated)} /> : null}
          {item.blockedPluginCount ? <KeyValue label="Blocklist" value={`${item.blockedPluginCount} plugins`} /> : null}
        </PanelSection>

        {item.issues.length ? <PanelSection title="Attention">
          {item.issues.map((issue) => <div key={issue}
            className="mb-2 flex items-start gap-2 rounded-control border border-warn/30 px-3 py-2 text-xs leading-5 text-warn last:mb-0">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {issue}
          </div>)}
        </PanelSection> : null}

        <PanelSection title="Files">
          <PathRow icon={<FolderGit2 size={13} />} label="Installed at" value={item.installLocation} />
          <PathRow icon={<Box size={13} />} label="Catalog" value={item.catalogPath} />
        </PanelSection>

        <PanelSection title="Declarations">
          {item.declarations.map((declaration) => <div key={declaration.source}
            className="mb-2 overflow-hidden rounded-control border border-border-subtle last:mb-0">
            <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
              <span className="text-xs font-medium text-text-muted">{declaration.label}</span>
              {declaration.effective ? <span className="rounded border border-border px-1.5 py-0.5 text-[9px] uppercase text-text-faint">effective</span> : null}
            </div>
            <pre className="overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-[11px] leading-5 text-text-faint">
              {JSON.stringify(declaration.value, null, 2)}
            </pre>
          </div>)}
          {item.declarations.length === 0 ? <p className="text-xs leading-5 text-text-faint">
            Claude owns this runtime registration. Add a declaration to manage its source through settings.
          </p> : null}
        </PanelSection>

        <PanelSection title="Management">
          {editableDeclarations.map((declaration) => <div key={declaration.source}
            className="mb-2 grid grid-cols-[1fr_auto] gap-2 last:mb-0">
            <button type="button" onClick={() => onEdit(declaration)}
              className="touch-control flex h-10 items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97]">
              <Pencil size={13} /> Edit {declaration.label}
            </button>
            <button type="button" onClick={() => onRemove(declaration)}
              aria-label={`Remove ${declaration.label} declaration`}
              className="touch-control flex h-10 w-10 items-center justify-center rounded-control border border-border text-text-faint hover:border-danger/50 hover:text-danger active:scale-[0.97]">
              <Trash2 size={13} />
            </button>
          </div>)}
          {item.registered ? <div className="mt-3 rounded-control border border-border-subtle px-3 py-2.5 text-[11px] leading-5 text-text-faint">
            Refreshing or unregistering a runtime clone can perform network work or uninstall plugins.
            Those Claude CLI actions stay unavailable until their full blast radius can be reviewed.
          </div> : null}
        </PanelSection>
      </div>
    </aside>
  </div>;
}

function PathRow({ icon, label, value }: { icon: ReactNode; label: string; value?: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <div className="mb-2 rounded-control border border-border-subtle px-3 py-2 text-xs text-text-faint last:mb-0">
    {label}: unavailable
  </div>;
  return <div className="mb-2 rounded-control border border-border-subtle px-3 py-2 last:mb-0">
    <div className="flex items-center gap-2 text-[11px] text-text-faint">
      {icon}<span>{label}</span>
      <button type="button" aria-label={`Copy ${label}`}
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          });
        }}
        className="touch-icon-target ml-auto flex h-7 w-7 items-center justify-center rounded-control hover:bg-bg-hover">
        {copied ? <CheckCircle2 size={12} /> : <Copy size={12} />}
      </button>
    </div>
    <div className="mt-1 break-all font-mono text-[10px] leading-4 text-text-muted">{value}</div>
  </div>;
}

function Notice({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`mb-3 flex items-start gap-2 rounded-panel border px-3 py-2.5 text-xs leading-5 ${
    danger ? "border-danger/30 text-danger" : "border-warn/30 text-warn"
  }`}>
    <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {children}
  </div>;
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
  return <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-3 border-b border-border-subtle py-2 text-xs last:border-b-0">
    <span className="text-text-faint">{label}</span>
    <span className="min-w-0 break-words text-text-muted">{value}</span>
  </div>;
}
function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

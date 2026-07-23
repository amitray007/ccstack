import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  GitBranch,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useAppScope } from "../../contexts/ScopeContext";
import { useWorktrees } from "../../hooks/useWorktrees";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import type {
  WorktreeInventory,
  WorktreeSettingKey,
  WorktreeSettingSource,
} from "../../lib/worktrees-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { PanelSash } from "../skills/PanelSash";
import { WorktreeEditorModal, type WorktreeEditorIntent } from "./WorktreeEditorModal";

const SETTINGS: Array<{
  key: WorktreeSettingKey;
  label: string;
  description: string;
  effect: string;
}> = [
  {
    key: "baseRef",
    label: "Starting ref",
    description: "Branch new worktrees from the remote default branch or current local HEAD.",
    effect: "Next worktree",
  },
  {
    key: "bgIsolation",
    label: "Background isolation",
    description: "Choose whether background sessions use isolated worktrees.",
    effect: "Next background session",
  },
  {
    key: "symlinkDirectories",
    label: "Symlinked directories",
    description: "Share selected directories with the main checkout to reduce disk use.",
    effect: "Next worktree",
  },
  {
    key: "sparsePaths",
    label: "Sparse paths",
    description: "Limit new worktrees to selected monorepo paths.",
    effect: "Next worktree",
  },
];

export function WorktreesScreen({ onSelectionChange, panelCollapsed = false, onNavigate }: {
  onSelectionChange: (selected: boolean) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
}) {
  const { scope } = useAppScope();
  const inventory = useWorktrees();
  const [selectedKey, setSelectedKey] = useState<WorktreeSettingKey | null>(null);
  const [editor, setEditor] = useState<WorktreeEditorIntent | null>(null);
  const selected = SETTINGS.find((item) => item.key === selectedKey) ?? null;
  const data = inventory.data;

  useEffect(() => onSelectionChange(selected !== null), [onSelectionChange, selected]);

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CompactNav activeLabel="Worktrees" counts={{}} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Worktrees</h1>
          <span className="text-xs text-text-faint">
            {scope.kind === "project"
              ? `${data?.runtime.length ?? 0} linked`
              : `${data?.configuredCount ?? 0} configured`}
          </span>
        </div>
        <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
      </div>
      <p className="mb-4 mt-0.5 text-xs leading-5 text-text-faint">
        {scope.kind === "project"
          ? "Project worktree defaults, copy patterns, and a read-only view of linked Git worktrees. ccstack never creates or removes worktrees here."
          : "Global defaults applied when Claude creates future worktrees. Existing worktrees are unaffected."}
      </p>

      {data?.issues.map((issue) => <Notice key={issue}>{issue}</Notice>)}

      {inventory.isLoading ? <Message>Loading worktree configuration…</Message>
        : inventory.isError || !data ? <Message danger>Could not load worktree configuration.</Message>
        : <>
          {scope.kind === "project" && data.include ? <IncludeCard
            inventory={data}
            onEdit={() => setEditor({ mode: "include", inventory: data })}
            onRemove={() => setEditor({ mode: "remove-include", inventory: data })}
          /> : null}

          <SettingsTable inventory={data} selectedKey={selectedKey}
            onSelect={(key) => setSelectedKey((current) => current === key ? null : key)}
            onAdd={() => setEditor({ mode: "setting" })} />

          {scope.kind === "project" ? <RuntimeTable inventory={data} /> : null}
        </>}
    </main>

    {selected && data && !panelCollapsed ? <WorktreePanel
      definition={selected}
      inventory={data}
      onClose={() => setSelectedKey(null)}
      onEdit={(source) => setEditor({ mode: "setting", key: selected.key, source })}
      onAdd={() => setEditor({ mode: "setting", key: selected.key })}
      onRemove={(source) => setEditor({
        mode: "remove-setting",
        key: selected.key,
        source,
      })}
    /> : null}
    <WorktreeEditorModal intent={editor} onClose={() => setEditor(null)} />
  </>;
}

function IncludeCard({ inventory, onEdit, onRemove }: {
  inventory: WorktreeInventory;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const include = inventory.include!;
  return <section className="mb-4 overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
    <div className="flex min-h-12 items-center gap-3 border-b border-border-subtle px-3.5">
      <FileText size={14} className="shrink-0 text-text-faint" />
      <div className="min-w-0 flex-1">
        <div className="text-ui font-medium text-text">.worktreeinclude</div>
        <div className="mt-0.5 truncate font-mono text-[10px] text-text-faint" title={include.path}>{include.path}</div>
      </div>
      <span className="text-xs text-text-faint">{include.patterns.length} patterns</span>
      <button type="button" onClick={onEdit}
        className="touch-control flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-border px-3 text-xs text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97]">
        <Pencil size={12} /> {include.exists ? "Edit" : "Create"}
      </button>
      {include.exists ? <button type="button" onClick={onRemove} aria-label="Remove .worktreeinclude"
        className="touch-icon-target flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-border text-text-faint hover:border-danger/50 hover:text-danger active:scale-[0.97]">
        <Trash2 size={12} />
      </button> : null}
    </div>
    {include.patterns.length ? <div className="divide-y divide-border-subtle">
      {include.patterns.map((pattern) => <div key={`${pattern.line}:${pattern.pattern}`}
        className="grid min-h-10 grid-cols-[minmax(150px,0.8fr)_minmax(220px,1.2fr)] items-center gap-4 px-3.5 py-2 max-[560px]:grid-cols-1 max-[560px]:gap-1">
        <span className="font-mono text-xs text-text">{pattern.pattern}</span>
        <span className={`flex items-start gap-1.5 text-[11px] leading-4 ${
          pattern.status === "eligible" ? "text-ok"
            : pattern.status === "unchecked" ? "text-text-faint" : "text-warn"
        }`}>
          {pattern.status === "eligible" ? <CheckCircle2 size={12} className="mt-0.5 shrink-0" />
            : pattern.status === "unchecked" ? null : <AlertTriangle size={12} className="mt-0.5 shrink-0" />}
          {pattern.detail}
        </span>
      </div>)}
    </div> : <div className="px-3.5 py-3 text-xs leading-5 text-text-faint">
      No copy patterns yet. Add gitignored local files such as <code className="font-mono text-text-muted">.env</code>.
    </div>}
  </section>;
}

function SettingsTable({ inventory, selectedKey, onSelect, onAdd }: {
  inventory: WorktreeInventory;
  selectedKey: WorktreeSettingKey | null;
  onSelect: (key: WorktreeSettingKey) => void;
  onAdd: () => void;
}) {
  return <section className="mb-4 overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
    <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-3.5">
      <span className="text-ui font-medium text-text">Creation defaults</span>
      <span className="text-xs text-text-faint">4 settings</span>
      <button type="button" onClick={onAdd} aria-label="Add worktree setting"
        className="touch-icon-target ml-auto flex h-8 w-8 items-center justify-center rounded-control border border-border text-text-faint hover:border-border-strong hover:text-text active:scale-[0.97]">
        <Plus size={13} />
      </button>
    </div>
    <div className="grid min-h-[30px] grid-cols-[minmax(220px,1.2fr)_minmax(160px,0.8fr)_130px] items-center border-b border-border-subtle bg-bg-app/30 px-3 text-xs text-text-faint max-[600px]:grid-cols-[minmax(170px,1fr)_120px]">
      <span>Setting</span>
      <span className="max-[600px]:hidden">Value</span>
      <span>Effect</span>
    </div>
    {SETTINGS.map((definition) => {
      const sources = sourcesFor(inventory, definition.key);
      return <button key={definition.key} type="button" onClick={() => onSelect(definition.key)}
        className={`grid min-h-[58px] w-full grid-cols-[minmax(220px,1.2fr)_minmax(160px,0.8fr)_130px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[600px]:grid-cols-[minmax(170px,1fr)_120px] ${
          selectedKey === definition.key ? "bg-bg-active" : ""
        }`}>
        <span className="min-w-0 pr-4">
          <span className="block truncate text-ui font-medium text-text">{definition.label}</span>
          <span className="mt-0.5 block truncate text-[11px] leading-4 text-text-faint">{definition.description}</span>
        </span>
        <span className="min-w-0 truncate pr-4 font-mono text-[11px] text-text-muted max-[600px]:hidden">
          {displaySetting(inventory, definition.key, sources)}
        </span>
        <span className="text-[11px] leading-4 text-text-faint">{definition.effect}</span>
      </button>;
    })}
  </section>;
}

function RuntimeTable({ inventory }: { inventory: WorktreeInventory }) {
  return <section className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
    <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-3.5">
      <span className="text-ui font-medium text-text">Linked Git worktrees</span>
      <span className="text-xs text-text-faint">{inventory.runtime.length}</span>
      <span className="ml-auto text-[11px] text-text-faint">Read-only</span>
    </div>
    {inventory.runtime.length ? <div className="divide-y divide-border-subtle">
      {inventory.runtime.map((worktree) => <div key={worktree.path}
        className="grid min-h-12 grid-cols-[minmax(240px,1.3fr)_minmax(120px,0.7fr)_90px] items-center gap-4 px-3.5 py-2 max-[600px]:grid-cols-[minmax(180px,1fr)_90px]">
        <span className="min-w-0">
          <span className="block truncate font-mono text-[11px] text-text" title={worktree.path}>{worktree.path}</span>
          <span className="mt-0.5 block truncate text-[10px] text-text-faint">{worktree.head?.slice(0, 10) ?? "Unknown HEAD"}</span>
        </span>
        <span className="truncate text-xs text-text-muted max-[600px]:hidden">{worktree.branch ?? (worktree.detached ? "Detached HEAD" : "No branch")}</span>
        <span className="text-[11px] text-text-faint">{worktree.standardClaudeDirectory ? "Claude" : "Git"}</span>
      </div>)}
    </div> : <div className="px-3.5 py-4 text-xs leading-5 text-text-faint">
      No linked worktrees were reported by Git.
    </div>}
  </section>;
}

function WorktreePanel({ definition, inventory, onClose, onEdit, onAdd, onRemove }: {
  definition: (typeof SETTINGS)[number];
  inventory: WorktreeInventory;
  onClose: () => void;
  onEdit: (source: WorktreeSettingSource) => void;
  onAdd: () => void;
  onRemove: (source: WorktreeSettingSource) => void;
}) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const sources = sourcesFor(inventory, definition.key);
  const selectedSources = sources.filter((source) => source.editable);
  return <div className={overlay
    ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app"
    : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging}
      onDoubleClick={panel.resetWidth} onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-4">
        <GitBranch size={14} className="shrink-0 text-text-faint" />
        <span className="min-w-0 flex-1 truncate font-medium text-text">{definition.label}</span>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><X size={14} /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PanelSection title="Behavior">
          <p className="mb-3 text-xs leading-5 text-text-muted">{definition.description}</p>
          <KeyValue label="Effective" value={displaySetting(inventory, definition.key, sources)} />
          <KeyValue label="Effect" value={definition.effect} />
          {definition.key === "baseRef" ? <KeyValue label="Origin" value={inventory.hasOrigin === false ? "Not configured · fresh falls back to HEAD" : "Available or not checked"} /> : null}
          {definition.key === "symlinkDirectories" || definition.key === "sparsePaths"
            ? <div className="mt-3 rounded-control border border-warn/30 px-3 py-2.5 text-[11px] leading-5 text-warn">
              Array merging across settings scopes is not verified. Values are shown per source rather than as one authoritative merged list.
            </div> : null}
        </PanelSection>
        <PanelSection title="Sources">
          {sources.map((source) => <div key={source.source}
            className="mb-2 rounded-control border border-border-subtle px-3 py-2 last:mb-0">
            <div className="text-xs font-medium text-text-muted">{source.label}</div>
            <pre className="mt-1 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-text-faint">
              {JSON.stringify(source.value[definition.key], null, 2)}
            </pre>
          </div>)}
          {sources.length === 0 ? <p className="text-xs leading-5 text-text-faint">Using Claude's default.</p> : null}
        </PanelSection>
        <PanelSection title="Management">
          {selectedSources.map((source) => <div key={source.source}
            className="mb-2 grid grid-cols-[1fr_auto] gap-2 last:mb-0">
            <button type="button" onClick={() => onEdit(source)}
              className="touch-control flex h-10 items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97]">
              <Pencil size={13} /> Edit {source.label}
            </button>
            <button type="button" onClick={() => onRemove(source)}
              aria-label={`Remove ${source.label} ${definition.label}`}
              className="touch-control flex h-10 w-10 items-center justify-center rounded-control border border-border text-text-faint hover:border-danger/50 hover:text-danger active:scale-[0.97]">
              <Trash2 size={13} />
            </button>
          </div>)}
          <button type="button" onClick={onAdd}
            className="touch-control mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97]">
            <Plus size={13} /> Set at selected scope
          </button>
        </PanelSection>
      </div>
    </aside>
  </div>;
}

function sourcesFor(inventory: WorktreeInventory, key: WorktreeSettingKey) {
  return inventory.settings.filter((source) => source.value[key] !== undefined);
}
function displaySetting(
  inventory: WorktreeInventory,
  key: WorktreeSettingKey,
  sources: WorktreeSettingSource[],
) {
  if (key === "baseRef") return inventory.effective.baseRef;
  if (key === "bgIsolation") return inventory.effective.bgIsolation;
  if (!sources.length) return "Not configured";
  const values = sources.map((source) => source.value[key]);
  if (values.length === 1 && Array.isArray(values[0])) return `${values[0].length} paths`;
  return `${values.length} scoped lists`;
}
function Notice({ children }: { children: ReactNode }) {
  return <div className="mb-3 flex items-start gap-2 rounded-panel border border-warn/30 px-3 py-2.5 text-xs leading-5 text-warn">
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

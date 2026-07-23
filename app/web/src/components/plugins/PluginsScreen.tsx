import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, ChevronRight, Plus, Search, ShieldAlert } from "lucide-react";
import { useAppScope } from "../../contexts/ScopeContext";
import { usePluginEnablement } from "../../hooks/usePluginEnablement";
import { usePluginOperations } from "../../hooks/usePluginOperations";
import { usePlugins } from "../../hooks/usePlugins";
import {
  PluginChangeBlockedError,
  pluginOperationKey,
  provenanceLabel,
  type PluginInstallRecord,
  type PluginListItem,
  type PluginOperationAction,
  type PluginWriteState,
} from "../../lib/plugins-api";
import type { UndoToastState } from "../skills/UndoToast";
import { isImplementedSurface, type NavigationInput, type NavigationTarget } from "../../navigation";
import { Chip } from "../skills/Chip";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { PluginCascadeModal, type PluginCascadeData } from "./PluginCascadeModal";
import { PluginDetailPanel } from "./PluginDetailPanel";
import { PluginInstallModal } from "./PluginInstallModal";
import { PluginOperationModal, type PluginOperationModalData } from "./PluginOperationModal";
import { PluginToggle } from "./PluginToggle";

export function PluginsScreen({
  onSelectionChange,
  onToastRequest,
  onNavigate,
}: {
  onSelectionChange: (hasSelection: boolean) => void;
  onToastRequest: (toast: UndoToastState | null) => void;
  onNavigate: (target: NavigationInput) => void;
}) {
  const { scope } = useAppScope();
  const { data: plugins, isLoading, isError } = usePlugins();
  const { applyState } = usePluginEnablement(onToastRequest);
  const { previewOperation, applyOperation } = usePluginOperations(onToastRequest);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [cascade, setCascade] = useState<PluginCascadeData | null>(null);
  const [operation, setOperation] = useState<PluginOperationModalData | null>(null);
  const [operationPendingKey, setOperationPendingKey] = useState<string | null>(null);
  const [installOpen, setInstallOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const all = useMemo(() => plugins ?? [], [plugins]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((item) =>
      item.displayName.toLowerCase().includes(needle) ||
      item.id.toLowerCase().includes(needle) ||
      (item.description ?? "").toLowerCase().includes(needle),
    );
  }, [all, query]);
  const selected = all.find((item) => item.id === selectedId) ?? null;

  useEffect(() => onSelectionChange(selected !== null), [onSelectionChange, selected]);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "/" && document.activeElement !== searchRef.current) {
        const target = event.target as HTMLElement | null;
        if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape" && selected) setSelectedId(null);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  async function setState(item: PluginListItem, state: PluginWriteState, cascadeChange = false) {
    setPendingId(item.id);
    try {
      await applyState(item, state, { cascade: cascadeChange });
    } catch (error) {
      if (error instanceof PluginChangeBlockedError && error.code === "reverse-dependency" && error.details.closure) {
        setCascade({
          item,
          closure: error.details.closure,
          onConfirm: () => setState(item, "disabled", true),
        });
        return;
      }
      onToastRequest({
        message: error instanceof Error ? error.message : `Could not update '${item.displayName}'.`,
        onUndo: () => {},
      });
      if (cascadeChange) throw error;
    } finally {
      setPendingId(null);
    }
  }

  async function openOperation(
    item: PluginListItem,
    install: PluginInstallRecord,
    action: PluginOperationAction,
  ) {
    const key = pluginOperationKey(item.id, install, action);
    setOperationPendingKey(key);
    try {
      const preview = await previewOperation(item, install, action);
      setOperation({
        preview,
        onConfirm: async (keepData) => {
          setOperationPendingKey(key);
          try {
            await applyOperation(preview, keepData);
            if (action === "uninstall") setSelectedId(null);
          } finally {
            setOperationPendingKey(null);
          }
        },
      });
    } catch (error) {
      onToastRequest({
        message: error instanceof Error ? error.message : `Could not prepare '${item.displayName}'.`,
      });
    } finally {
      setOperationPendingKey(null);
    }
  }

  const installedCount = all.filter((item) => item.installed).length;
  const enabledCount = all.filter((item) => item.effectiveEnabled && item.installed).length;
  const orphanCount = all.filter((item) => item.orphanReason).length;

  return (
    <>
      <main className="plugins-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
        <div className="plugins-page-header mb-1 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <CompactNav
              activeLabel="Plugins"
              counts={{ Plugins: all.length }}
              onSelect={(label) => {
                if (isImplementedSurface(label)) onNavigate(label);
              }}
            />
            <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Plugins</h1>
            {plugins ? (
              <span className="mt-0.5 min-w-0 whitespace-nowrap text-ui tabular-nums text-text-faint">
                {installedCount} {scope.kind === "user" ? "user" : "project"} plugin{installedCount === 1 ? "" : "s"}
                <span className="plugins-summary-detail">
                  {` · ${enabledCount} enabled`}{orphanCount ? ` · ${orphanCount} stale` : ""}
                </span>
              </span>
            ) : null}
          </div>
          <div className="plugins-header-actions flex min-w-0 shrink-0 items-center gap-3">
            <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
            <div className="plugins-search touch-control flex h-8 w-[260px] min-w-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
              <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") event.currentTarget.blur();
                }}
                placeholder="Search plugins…"
                className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none"
              />
              <kbd className="rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">/</kbd>
            </div>
            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="touch-control flex h-8 shrink-0 items-center gap-1.5 rounded-control bg-text px-3 text-ui font-medium text-bg-app hover:opacity-90"
            >
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              Add plugin
            </button>
          </div>
        </div>
        <p className="mb-4 mt-0.5 text-xs text-text-faint">
          Enablement is scope-specific. Whole-plugin changes need <b className="font-medium text-text">/reload-plugins</b> or a new session.
        </p>

        {isLoading ? (
          <SurfaceMessage>Loading plugins…</SurfaceMessage>
        ) : isError ? (
          <SurfaceMessage danger>Could not load plugins.</SurfaceMessage>
        ) : filtered.length === 0 ? (
          <SurfaceMessage>
            {query.trim()
              ? "No plugins match your search."
              : scope.kind === "user"
                ? "No user-level plugins are installed."
                : `No plugins are installed for ${scope.label}.`}
          </SurfaceMessage>
        ) : (
          <section aria-label="Configured plugins" className="overflow-clip rounded-panel border border-border-subtle bg-bg-raised">
            <div aria-hidden="true" className="plugin-grid grid min-h-[30px] items-center border-b border-border-subtle bg-bg-app/30 px-3 py-1 text-xs text-text-faint">
              <span />
              <span>Plugin</span>
              <span className="plugin-install-column">Installed</span>
              <span className="plugin-version-column">Version</span>
              <span className="plugin-state-column">Enablement</span>
              <span />
            </div>
            <div role="list">
              {filtered.map((item) => (
                <PluginRow
                  key={item.id}
                  item={item}
                  selected={selectedId === item.id}
                  pending={pendingId === item.id}
                  onSelect={() => setSelectedId((current) => current === item.id ? null : item.id)}
                  onToggle={() => void setState(item, item.effectiveEnabled ? "disabled" : "enabled")}
                />
              ))}
            </div>
          </section>
        )}
      </main>

      {selected ? (
        <PluginDetailPanel
          item={selected}
          pending={pendingId === selected.id}
          operationPendingKey={operationPendingKey}
          onSetState={(state) => void setState(selected, state)}
          onOperation={(install, action) => void openOperation(selected, install, action)}
          onNavigateComponent={(target: NavigationTarget) => onNavigate(target)}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
      <PluginCascadeModal data={cascade} onClose={() => setCascade(null)} />
      <PluginOperationModal data={operation} onClose={() => setOperation(null)} />
      <PluginInstallModal
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        onToastRequest={onToastRequest}
      />
    </>
  );
}

function PluginRow({
  item,
  selected,
  pending,
  onSelect,
  onToggle,
}: {
  item: PluginListItem;
  selected: boolean;
  pending: boolean;
  onSelect: () => void;
  onToggle: () => void;
}) {
  const disabledReason = item.orphanReason
    ? "Stale settings reference; open details to remove it."
    : undefined;
  const installScopes = [...new Set(item.installs.map((install) => install.scope))];

  return (
    <div
      role="listitem"
      tabIndex={0}
      aria-selected={selected}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          onSelect();
        } else if (event.key === " " && !disabledReason) {
          event.preventDefault();
          onToggle();
        }
      }}
      className={[
        "plugin-grid grid min-h-[52px] cursor-pointer items-center border-b border-border-subtle px-3 py-1.5 last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus",
        selected ? "bg-bg-active" : "hover:bg-bg-hover",
      ].join(" ")}
    >
      <PluginToggle
        enabled={item.effectiveEnabled}
        pending={pending}
        disabledReason={disabledReason}
        onToggle={disabledReason ? undefined : onToggle}
      />
      <div className="min-w-0 pr-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-ui font-medium text-text">{item.displayName}</span>
          {item.orphanReason ? <Chip variant="warn">stale</Chip> : null}
          {item.risks.length > 0 ? (
            <span title={`Declares ${item.risks.join(", ")}`} className="text-warn">
              <ShieldAlert aria-label={`Declares ${item.risks.join(", ")}`} className="h-3.5 w-3.5" />
            </span>
          ) : null}
        </div>
        <p className="truncate text-xs text-text-faint">{item.description ?? item.id}</p>
      </div>
      <div className="plugin-install-column min-w-0">
        {installScopes.length > 0 ? (
          <span className="truncate text-xs text-text-muted">{installScopes.join(", ")}</span>
        ) : (
          <span className="flex items-center gap-1 text-xs text-warn"><AlertTriangle className="h-3 w-3" /> none</span>
        )}
      </div>
      <div className="plugin-version-column min-w-0 pr-2">
        <span className="block truncate text-xs text-text-muted">
          {item.versionKind === "unversioned" ? "unversioned" : item.versionKind === "not-installed" ? "—" : item.version}
        </span>
        {item.shortCommit ? <span className="block font-mono text-[10px] text-text-faint">{item.shortCommit}</span> : null}
      </div>
      <div className="plugin-state-column min-w-0 pr-2">
        <span className="block truncate text-xs text-text-muted">
          {item.effectiveEnabled ? "Enabled" : "Disabled"}
        </span>
        <span className="block truncate text-[10px] text-text-faint">
          {provenanceLabel(item.winningSource)}
        </span>
      </div>
      <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 justify-self-end text-text-faint" />
    </div>
  );
}

function SurfaceMessage({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return (
    <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>
      {children}
    </div>
  );
}

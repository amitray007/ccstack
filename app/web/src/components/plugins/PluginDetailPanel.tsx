import { AlertTriangle, Box, Braces, Cable, FileCode2, Package, ShieldAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { useAppScope } from "../../contexts/ScopeContext";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import type { PluginListItem, PluginWriteState } from "../../lib/plugins-api";
import { provenanceLabel } from "../../lib/plugins-api";
import { Chip } from "../skills/Chip";
import { PanelSash } from "../skills/PanelSash";
import { PluginToggle } from "./PluginToggle";

export function PluginDetailPanel({
  item,
  pending,
  onSetState,
  onClose,
}: {
  item: PluginListItem;
  pending: boolean;
  onSetState: (state: PluginWriteState) => void;
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const targetSource = scope.kind === "user" ? "userSettings" : "projectSettings";
  const targetTier = item.perTier.find((tier) => tier.source === targetSource);
  const componentRows = componentLabels(item);
  const cannotToggle = item.orphanReason
    ? "This is a stale setting, not an installed plugin."
    : !item.availableInProject
      ? "This plugin is not installed for the selected project."
      : undefined;

  return (
    <div
      className={overlay
        ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app"
        : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
      style={{ width: fullscreen ? "100vw" : panel.width }}
    >
      {fullscreen ? null : (
        <PanelSash
          value={panel.width}
          min={panel.MIN_WIDTH}
          max={panel.MAX_WIDTH}
          onPointerDown={panel.startDrag}
          isDragging={panel.isDragging}
          onDoubleClick={panel.resetWidth}
          onResizeBy={panel.resizeBy}
          onResizeTo={panel.setPanelWidth}
        />
      )}
      <aside data-hairline-left className="flex min-h-0 min-w-0 flex-1 flex-col border-l border-border-subtle bg-bg-app">
        <header className="flex min-h-14 items-center gap-3 border-b border-border-subtle px-4">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control border border-border bg-bg-raised text-text-muted">
            <Package aria-hidden="true" className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-title font-semibold text-text">{item.displayName}</h2>
            <p className="truncate font-mono text-[11px] text-text-faint">{item.id}</p>
          </div>
          <button
            type="button"
            aria-label="Close plugin details"
            onClick={onClose}
            className="touch-icon-target flex h-8 w-8 items-center justify-center rounded-control text-text-faint hover:bg-bg-active hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {item.orphanReason ? (
            <div className="m-4 flex gap-2.5 rounded-panel border border-warn/20 bg-warn/5 p-3 text-xs leading-5 text-text-muted">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
              <p>
                This settings key points to {item.orphanReason === "unknown-marketplace" ? "an unknown marketplace" : "a plugin that is not installed"}.
                It does not load anything. Use inherited state below to remove the stale key safely.
              </p>
            </div>
          ) : null}
          {!item.orphanReason && !item.availableInProject ? (
            <div className="m-4 flex gap-2.5 rounded-panel border border-border-subtle bg-bg-raised p-3 text-xs leading-5 text-text-muted">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-text-faint" />
              <p>
                This plugin is installed for a different project and is not available in the selected project.
                Its configured state is shown for provenance, but changing it here would not load the plugin.
              </p>
            </div>
          ) : null}

          <PanelSection title="Enablement">
            <div className="flex items-center gap-3 rounded-control border border-border-subtle bg-bg-raised px-3 py-2.5">
              <PluginToggle
                enabled={item.effectiveEnabled}
                pending={pending}
                disabledReason={cannotToggle}
                onToggle={cannotToggle ? undefined : () => onSetState(item.effectiveEnabled ? "disabled" : "enabled")}
              />
              <div className="min-w-0 flex-1">
                <p className="text-ui font-medium text-text">{item.effectiveEnabled ? "Enabled" : "Disabled"}</p>
                <p className="text-xs text-text-faint">
                  {item.winningSource ? `Set by ${provenanceLabel(item.winningSource)}` : `Using plugin default (${item.defaultEnabled ? "enabled" : "disabled"})`}
                </p>
              </div>
              <Chip>{provenanceLabel(item.winningSource)}</Chip>
            </div>

            {item.perTier.length > 0 ? (
              <div className="mt-2 overflow-hidden rounded-control border border-border-subtle">
                {item.perTier.map((tier) => (
                  <div key={tier.source} className="flex min-h-8 items-center gap-2 border-b border-border-subtle px-3 last:border-b-0">
                    <span className="min-w-0 flex-1 text-xs text-text-muted">{provenanceLabel(tier.source)}</span>
                    <span className="text-xs text-text-faint">{tier.state}</span>
                    {tier.isWinner ? <Chip variant="state">effective</Chip> : null}
                  </div>
                ))}
              </div>
            ) : null}

            {targetTier ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => onSetState("inherit")}
                className="mt-2 text-xs font-medium text-text-muted underline decoration-text-faint underline-offset-2 hover:text-text hover:decoration-text disabled:opacity-50"
              >
                Use inherited setting at {scope.kind === "user" ? "Global" : "Project"} scope
              </button>
            ) : null}
            <p className="mt-2 text-[11px] leading-4 text-text-faint">
              Whole-plugin changes need <span className="font-mono">/reload-plugins</span>. Running monitors continue until the session ends.
            </p>
          </PanelSection>

          {item.risks.length > 0 ? (
            <PanelSection title="Runtime reach">
              <div className="flex gap-2.5 rounded-panel border border-warn/20 bg-warn/5 p-3">
                <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-text">This plugin runs more than prompts.</p>
                  <p className="mt-0.5 text-xs leading-5 text-text-muted">
                    It declares {item.risks.join(", ")}. Disabling removes those capabilities together with its skills and agents.
                  </p>
                </div>
              </div>
            </PanelSection>
          ) : null}

          <PanelSection title="Components">
            {componentRows.length === 0 ? (
              <p className="text-xs text-text-faint">No conventional components were found in the installed copy.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {componentRows.map(({ label, count, icon: Icon }) => (
                  <div key={label} className="flex min-h-9 items-center gap-2 rounded-control border border-border-subtle bg-bg-raised px-2.5">
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 text-text-faint" />
                    <span className="min-w-0 flex-1 truncate text-xs text-text-muted">{label}</span>
                    <span className="text-xs tabular-nums text-text-faint">{count}</span>
                  </div>
                ))}
              </div>
            )}
          </PanelSection>

          <PanelSection title="Dependencies">
            {item.dependencies.length === 0 && item.reverseDependents.length === 0 ? (
              <p className="text-xs text-text-faint">No declared plugin dependencies.</p>
            ) : (
              <div className="space-y-3">
                <DependencyList label="Requires" items={item.dependencies} />
                <DependencyList label="Required by" items={item.reverseDependents} />
              </div>
            )}
          </PanelSection>

          <PanelSection title="Installation">
            {item.installs.length === 0 ? (
              <p className="text-xs text-text-faint">No install record.</p>
            ) : item.installs.map((install, index) => (
              <div key={`${install.installPath}-${index}`} className="mb-3 last:mb-0">
                <div className="mb-1.5 flex items-center gap-2">
                  <Chip>{install.scope}</Chip>
                  <span className="text-xs text-text-muted">{versionLabel(item)}</span>
                  {item.shortCommit ? <span className="font-mono text-[11px] text-text-faint">{item.shortCommit}</span> : null}
                </div>
                <p className="break-all font-mono text-[11px] leading-4 text-text-faint">{install.installPath}</p>
                {install.projectPath ? <p className="mt-1 break-all font-mono text-[11px] leading-4 text-text-faint">Project: {install.projectPath}</p> : null}
              </div>
            ))}
          </PanelSection>
        </div>
      </aside>
    </div>
  );
}

function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-border-subtle px-4 py-4 last:border-b-0">
      <h3 className="mb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">{title}</h3>
      {children}
    </section>
  );
}

function DependencyList({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-text-muted">{label}</p>
      <div className="space-y-1">
        {items.map((id) => <p key={id} className="truncate font-mono text-[11px] text-text-faint">{id}</p>)}
      </div>
    </div>
  );
}

function componentLabels(item: PluginListItem) {
  const rows = [
    { label: "Skills", count: item.components.skills, icon: FileCode2 },
    { label: "Commands", count: item.components.commands, icon: Braces },
    { label: "Agents", count: item.components.agents, icon: Box },
    { label: "Hooks", count: item.components.hooks, icon: ShieldAlert },
    { label: "MCP servers", count: item.components.mcpServers, icon: Cable },
    { label: "LSP servers", count: item.components.lspServers, icon: Cable },
    { label: "Monitors", count: item.components.monitors, icon: ShieldAlert },
    { label: "Channels", count: item.components.channels, icon: Cable },
    { label: "Themes", count: item.components.themes, icon: Braces },
    { label: "Output styles", count: item.components.outputStyles, icon: FileCode2 },
  ];
  return rows.filter((row) => row.count > 0);
}

function versionLabel(item: PluginListItem): string {
  if (item.versionKind === "unversioned") return "Unversioned";
  if (item.versionKind === "not-installed") return "Not installed";
  return `Pinned to ${item.version}`;
}

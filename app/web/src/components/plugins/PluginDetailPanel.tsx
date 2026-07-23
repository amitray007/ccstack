import { AlertTriangle, Box, Braces, Cable, Check, ChevronDown, ChevronRight, Copy, CopyPlus, FileCode2, LoaderCircle, Package, RefreshCw, ShieldAlert, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import { usePluginComponents } from "../../hooks/usePluginComponents";
import { usePluginOwnedCopies } from "../../hooks/usePluginOwnedCopies";
import {
  applyPluginOwnedCopy,
  previewPluginOwnedCopy,
  type PluginOwnedCopyPlan,
  type PluginOwnedCopySelector,
} from "../../lib/plugin-owned-copies-api";
import {
  pluginOperationKey,
  provenanceLabel,
  type PluginComponentKind,
  type PluginComponentRef,
  type PluginInstallRecord,
  type PluginListItem,
  type PluginOperationAction,
  type PluginWriteState,
} from "../../lib/plugins-api";
import type { NavigationTarget } from "../../navigation";
import { FluidMiddleTruncate } from "../MiddleTruncate";
import { Chip } from "../skills/Chip";
import { PanelSash } from "../skills/PanelSash";
import { PluginOwnedCopyModal } from "../skills/PluginOwnedCopyModal";
import { PluginToggle } from "./PluginToggle";

export function PluginDetailPanel({
  item,
  pending,
  operationPendingKey,
  onSetState,
  onOperation,
  onNavigateComponent,
  onClose,
}: {
  item: PluginListItem;
  pending: boolean;
  operationPendingKey: string | null;
  onSetState: (state: PluginWriteState) => void;
  onOperation: (install: PluginInstallRecord, action: PluginOperationAction) => void;
  onNavigateComponent: (target: NavigationTarget) => void;
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const queryClient = useQueryClient();
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const targetSource = scope.kind === "user" ? "userSettings" : "projectSettings";
  const targetTier = item.perTier.find((tier) => tier.source === targetSource);
  const componentInventory = usePluginComponents(item.id);
  const ownedCopies = usePluginOwnedCopies();
  const componentGroups = groupComponents(componentInventory.data?.components ?? []);
  const [copyPlan, setCopyPlan] = useState<PluginOwnedCopyPlan | null>(null);
  const [copyPendingKey, setCopyPendingKey] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const cannotToggle = item.orphanReason
    ? "This is a stale setting, not an installed plugin."
    : undefined;

  function selectorFor(component: PluginComponentRef): PluginOwnedCopySelector | undefined {
    if (component.kind !== "skills" && component.kind !== "commands") return undefined;
    return {
      pluginId: component.pluginId,
      kind: component.kind,
      label: component.label,
      componentKey: component.key,
    };
  }

  function recordFor(component: PluginComponentRef) {
    return ownedCopies.data?.find((record) =>
      record.pluginId === component.pluginId &&
      record.kind === component.kind &&
      record.label === component.label
    );
  }

  async function beginOwnedCopy(component: PluginComponentRef) {
    const selector = selectorFor(component);
    if (!selector) return;
    setCopyPendingKey(component.key);
    setCopyError(null);
    try {
      setCopyPlan(await previewPluginOwnedCopy({
        projectDir: scopeProjectDir(scope),
        view: scope.kind,
      }, "adopt", selector));
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : "Could not review this owned copy.");
    } finally {
      setCopyPendingKey(null);
    }
  }

  async function confirmOwnedCopy(plan: PluginOwnedCopyPlan) {
    const component = componentInventory.data?.components.find((entry) =>
      entry.key === plan.componentKey
    );
    const selector = component ? selectorFor(component) : undefined;
    if (!component || !selector) {
      throw new Error("That plugin component is no longer available.");
    }
    const result = await applyPluginOwnedCopy({
      projectDir: scopeProjectDir(scope),
      view: scope.kind,
    }, plan.action, selector, plan.fingerprint);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["plugin-owned-copies"] }),
      queryClient.invalidateQueries({ queryKey: ["skills"] }),
      queryClient.invalidateQueries({ queryKey: ["commands"] }),
      queryClient.invalidateQueries({ queryKey: ["nav-counts"] }),
    ]);
    onNavigateComponent({
      surface: component.kind === "skills" ? "Skills" : "Commands",
      selectionId: result.newPath,
    });
  }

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
            {copyError ? (
              <p role="alert" className="mb-2 text-xs leading-5 text-danger">{copyError}</p>
            ) : null}
            {componentInventory.isLoading ? (
              <div className="flex items-center gap-2 text-xs text-text-faint">
                <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                Inspecting installed components…
              </div>
            ) : componentInventory.isError ? (
              <p className="text-xs text-danger">Could not inspect this plugin’s installed components.</p>
            ) : componentGroups.length === 0 ? (
              <p className="text-xs text-text-faint">No conventional components were found in the installed copy.</p>
            ) : (
              <div className="space-y-2">
                {componentGroups.map(({ kind, items }) => {
                  const meta = componentMeta(kind);
                  const Icon = meta.icon;
                  return (
                    <details key={kind} open className="group overflow-hidden rounded-control border border-border-subtle bg-bg-raised">
                      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-2.5 text-xs hover:bg-bg-active/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
                        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-text-faint transition-transform group-[&:not([open])]:-rotate-90" />
                        <Icon aria-hidden="true" className="h-3.5 w-3.5 text-text-faint" />
                        <span className="min-w-0 flex-1 font-medium text-text-muted">{meta.label}</span>
                        <span className="tabular-nums text-text-faint">{items.length}</span>
                      </summary>
                      <div className="border-t border-border-subtle">
                        {items.map((component) => {
                          const destination = component.destination;
                          const selector = selectorFor(component);
                          const ownedCopy = recordFor(component);
                          if (selector) {
                            return (
                              <div
                                key={component.key}
                                className="flex min-h-10 items-center gap-2 border-b border-border-subtle px-2 py-1 last:border-b-0"
                              >
                                <button
                                  type="button"
                                  title={component.sourcePath}
                                  disabled={!ownedCopy && destination.status !== "available"}
                                  onClick={() => {
                                    if (ownedCopy) {
                                      onNavigateComponent({
                                        surface: component.kind === "skills" ? "Skills" : "Commands",
                                        selectionId: ownedCopy.newPath,
                                      });
                                    } else if (destination.status === "available") {
                                      onNavigateComponent({
                                        surface: componentSurfaceTarget(destination.surface),
                                        selectionId: destination.selection.value,
                                        pluginId: component.pluginId,
                                      });
                                    }
                                  }}
                                  className="flex min-w-0 flex-1 items-center gap-2 rounded-control px-1 py-1 text-left hover:bg-bg-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-default disabled:hover:bg-transparent"
                                >
                                  <span className="min-w-0 flex-1 truncate text-xs text-text">{component.label}</span>
                                  <Chip>{component.install.scope}</Chip>
                                  {ownedCopy || destination.status === "available" ? (
                                    <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-faint" />
                                  ) : null}
                                </button>
                                {ownedCopy ? (
                                  <span className="shrink-0 text-[11px] text-text-faint">Owned</span>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label={`Create owned copy of ${component.label}`}
                                    title={`Create an editable copy of ${component.label}`}
                                    disabled={copyPendingKey === component.key}
                                    onClick={() => void beginOwnedCopy(component)}
                                    className="touch-control flex h-7 shrink-0 items-center gap-1.5 rounded-control border border-border px-2 text-[11px] text-text-muted hover:border-border-strong hover:text-text disabled:opacity-60"
                                  >
                                    {copyPendingKey === component.key
                                      ? <LoaderCircle aria-hidden="true" className="h-3 w-3 animate-spin" />
                                      : <CopyPlus aria-hidden="true" className="h-3 w-3" />}
                                    Create copy
                                  </button>
                                )}
                              </div>
                            );
                          }
                          return destination.status === "available" ? (
                            <button
                              key={component.key}
                              type="button"
                              title={component.sourcePath}
                              onClick={() => onNavigateComponent({
                                surface: componentSurfaceTarget(destination.surface),
                                selectionId: destination.selection.value,
                                pluginId: component.pluginId,
                              })}
                              className="flex min-h-9 w-full items-center gap-2 border-b border-border-subtle px-3 py-1.5 text-left last:border-b-0 hover:bg-bg-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
                            >
                              <span className="min-w-0 flex-1 truncate text-xs text-text">{component.label}</span>
                              <Chip>{component.install.scope}</Chip>
                              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-faint" />
                            </button>
                          ) : (
                            <div
                              key={component.key}
                              title={destination.reason}
                              className="flex min-h-9 items-center gap-2 border-b border-border-subtle px-3 py-1.5 last:border-b-0"
                            >
                              <span className="min-w-0 flex-1 truncate text-xs text-text-muted">{component.label}</span>
                              <Chip>{component.install.scope}</Chip>
                              <span className="text-[11px] text-text-faint">Viewer unavailable</span>
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  );
                })}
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
            ) : item.installs.map((install, index) => {
              const updateKey = pluginOperationKey(item.id, install, "update");
              const uninstallKey = pluginOperationKey(item.id, install, "uninstall");
              const operationPending = operationPendingKey === updateKey || operationPendingKey === uninstallKey;
              return (
                <div key={`${install.installPath}-${index}`} className="mb-2 rounded-control border border-border-subtle bg-bg-raised p-3 last:mb-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <Chip>{install.scope}</Chip>
                    <span className="text-xs text-text-muted">{install.version === "unknown" ? "Version unknown" : install.version}</span>
                    {install.gitCommitSha ? <span className="truncate font-mono text-[11px] text-text-faint">{install.gitCommitSha.slice(0, 8)}</span> : null}
                  </div>

                  <div className="mt-2 overflow-hidden rounded-control border border-border-subtle bg-bg-app">
                    <CopyablePath label="Installed at" value={install.installPath} />
                    {install.projectPath ? (
                      <CopyablePath label="Project" value={install.projectPath} className="border-t border-border-subtle" />
                    ) : null}
                  </div>

                  <div className="mt-2 flex items-center justify-end gap-1">
                    <button
                      type="button"
                      disabled={operationPending}
                      onClick={() => onOperation(install, "update")}
                      className="touch-control flex h-7 items-center gap-1.5 rounded-control border border-border px-2 text-xs text-text-muted hover:border-border-strong hover:text-text disabled:opacity-50"
                    >
                      {operationPendingKey === updateKey
                        ? <LoaderCircle aria-hidden="true" className="h-3 w-3 animate-spin" />
                        : <RefreshCw aria-hidden="true" className="h-3 w-3" />}
                      Update
                    </button>
                    <button
                      type="button"
                      disabled={operationPending || install.scope === "managed"}
                      title={install.scope === "managed" ? "Managed plugins cannot be uninstalled here." : "Uninstall this plugin from this scope"}
                      onClick={() => onOperation(install, "uninstall")}
                      className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-35"
                      aria-label={`Uninstall ${item.displayName} from ${install.scope} scope`}
                    >
                      {operationPendingKey === uninstallKey
                        ? <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                        : <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </PanelSection>
        </div>
      </aside>
      <PluginOwnedCopyModal
        plan={copyPlan}
        onClose={() => setCopyPlan(null)}
        onConfirm={confirmOwnedCopy}
      />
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

function CopyablePath({ label, value, className }: { label: string; value: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<number | null>(null);
  const copyLabel = label === "Installed at" ? "install path" : `${label.toLowerCase()} path`;

  useEffect(() => () => {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
  }, []);

  async function copyPath() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={`px-2.5 py-2 ${className ?? ""}`}>
      <div className="mb-0.5 flex items-center justify-between gap-2">
        <p className="text-[10px] font-medium uppercase tracking-[0.05em] text-text-faint">{label}</p>
        <button
          type="button"
          onClick={() => void copyPath()}
          aria-label={copied ? `${copyLabel} copied` : `Copy ${copyLabel}`}
          title={copied ? "Copied" : `Copy ${copyLabel}`}
          className="touch-icon-target -mr-1 -mt-1 flex h-6 w-6 items-center justify-center rounded-control text-text-faint hover:bg-bg-active hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {copied
            ? <Check aria-hidden="true" className="h-3.5 w-3.5" />
            : <Copy aria-hidden="true" className="h-3.5 w-3.5" />}
        </button>
      </div>
      <FluidMiddleTruncate value={value} tail={24} className="font-mono text-[11px] leading-4 text-text-muted" />
    </div>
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

function groupComponents(components: PluginComponentRef[]) {
  const groups = new Map<PluginComponentKind, PluginComponentRef[]>();
  for (const component of components) {
    groups.set(component.kind, [...(groups.get(component.kind) ?? []), component]);
  }
  return [...groups.entries()].map(([kind, items]) => ({ kind, items }));
}

function componentMeta(kind: PluginComponentKind) {
  const metadata = {
    skills: { label: "Skills", icon: FileCode2 },
    commands: { label: "Commands", icon: Braces },
    agents: { label: "Agents", icon: Box },
    hooks: { label: "Hooks", icon: ShieldAlert },
    mcpServers: { label: "MCP servers", icon: Cable },
    lspServers: { label: "LSP servers", icon: Cable },
    monitors: { label: "Monitors", icon: ShieldAlert },
    channels: { label: "Channels", icon: Cable },
    themes: { label: "Themes", icon: Braces },
    outputStyles: { label: "Output styles", icon: FileCode2 },
  } satisfies Record<PluginComponentKind, { label: string; icon: typeof Box }>;
  return metadata[kind];
}

function componentSurfaceTarget(
  surface: PluginComponentRef["destination"]["surface"],
): NavigationTarget["surface"] {
  const targets = {
    skills: "Skills",
    commands: "Commands",
    agents: "Agents",
    hooks: "Hooks",
    mcp: "MCP",
    lsp: "LSP",
    monitors: "Monitors",
    channels: "Channels",
    "theme-keys": "Theme & keys",
    "output-styles": "Output styles",
  } as const;
  return targets[surface];
}

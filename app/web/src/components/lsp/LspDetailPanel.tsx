import { ChevronRight, Copy, ExternalLink, X } from "lucide-react";
import type { ReactNode } from "react";
import type { LspServerListItem } from "../../lib/lsp-api";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import { FluidMiddleTruncate } from "../MiddleTruncate";
import { PanelSash } from "../skills/PanelSash";
import { LspToggle } from "./LspToggle";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="border-b border-border-subtle px-4 py-4">
    <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">{title}</h3>
    {children}
  </section>;
}

function KeyValue({ label, value, mono = false }: {
  label: string;
  value: ReactNode;
  mono?: boolean;
}) {
  return <div className="flex min-h-7 items-start gap-4 text-xs">
    <span className="w-28 shrink-0 text-text-faint">{label}</span>
    <span className={`min-w-0 flex-1 break-words text-text-muted ${mono ? "font-mono text-[11px]" : ""}`}>{value}</span>
  </div>;
}

function scopeLabel(scope: LspServerListItem["installScope"]) {
  if (scope === "user") return "Global · User";
  if (scope === "project") return "Project · shared";
  if (scope === "local") return "Local · private";
  return "Global · Managed";
}

function binaryLabel(item: LspServerListItem) {
  if (!item.valid) return "Invalid configuration";
  if (item.binary.status === "available") return "Available on PATH";
  if (item.binary.status === "missing") return "Executable missing";
  return "Resolution unknown";
}

function sourceKindLabel(kind: LspServerListItem["sourceKind"]) {
  if (kind === "marketplace") return "Marketplace entry";
  if (kind === "plugin-manifest") return "Plugin manifest";
  return "Plugin .lsp.json";
}

function provenanceLabel(source?: LspServerListItem["winningSource"]) {
  if (source === "policySettings") return "Managed policy";
  if (source === "localSettings") return "Local settings";
  if (source === "projectSettings") return "Project settings";
  if (source === "userSettings") return "User settings";
  return "Plugin default";
}

export function LspDetailPanel({ item, onToggle, onNavigate, onClose }: {
  item: LspServerListItem;
  onToggle: () => void;
  onNavigate: (label: string) => void;
  onClose: () => void;
}) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const configuration = item.configuration;
  const statusTone = !item.valid || item.binary.status === "missing"
    ? "bg-danger"
    : item.conflicts.length > 0
      ? "bg-warn"
      : item.binary.status === "available"
        ? "bg-ok"
        : "bg-text-faint";

  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle"
      data-hairline-left aria-label={`${item.name} LSP server details`}>
      <div className="flex min-h-11 flex-none items-center gap-2 border-b border-border-subtle pl-4 pr-3">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-bg-active font-mono text-[8px] text-text-muted">lsp</span>
        <span className="min-w-0 flex-1 truncate font-medium text-text">{item.name}</span>
        <button type="button" aria-label="Copy plugin identifier" title="Copy plugin identifier"
          onClick={() => void navigator.clipboard?.writeText(item.pluginId)}
          className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-7 w-7 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><Copy size={14} /></span>
        </button>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-7 w-7 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><X size={14} /></span>
        </button>
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="overflow-hidden border-b border-border-subtle bg-bg-raised px-4 py-3">
          <div className="flex min-w-0 items-start gap-3 overflow-hidden">
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="truncate font-mono text-[12px] text-text" title={item.pluginId}>{item.pluginId}</div>
              <FluidMiddleTruncate value={[configuration.command ?? "No command", ...configuration.args].join(" ")} tail={24}
                className="mt-1 font-mono text-[11px] leading-4 text-text-faint" />
            </div>
            <span className="shrink-0 rounded border border-border px-2 py-0.5 text-[11px] text-text-muted">{scopeLabel(item.installScope)}</span>
          </div>
        </div>

        <Section title="Enablement">
          <div className="flex items-center gap-3">
            <LspToggle enabled={item.effectiveEnabled} pluginName={item.pluginDisplayName}
              reason={item.canToggle ? undefined : item.toggleReason}
              onToggle={item.canToggle ? onToggle : undefined} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text">{item.effectiveEnabled ? "Plugin enabled" : "Plugin disabled"}</div>
              <p className="mt-0.5 text-[11px] leading-4 text-text-faint">
                This controls the entire <span className="text-text-muted">{item.pluginDisplayName}</span> plugin, including every component it provides.
              </p>
            </div>
          </div>
          <div className="mt-2.5 rounded-control border border-border-subtle px-3 py-2 text-[11px] leading-4 text-text-faint">
            Per-server LSP toggles do not exist in Claude Code. Changes apply to new sessions.
          </div>
        </Section>

        <Section title="Health">
          <KeyValue label="Configuration" value={item.valid ? "Valid" : "Invalid"} />
          <KeyValue label="Executable" value={binaryLabel(item)} />
          {item.binary.path ? <KeyValue label="Resolved path" value={item.binary.path} mono /> : null}
          {item.binary.reason ? <p className="mt-1 text-xs leading-5 text-text-faint">{item.binary.reason}</p> : null}
        </Section>

        <Section title="Coverage">
          {configuration.extensions.length > 0 ? <div className="overflow-hidden rounded-control border border-border-subtle">
            {configuration.extensions.map((mapping) => <div key={`${mapping.extension}:${mapping.language}`}
              className="grid min-h-8 grid-cols-[minmax(72px,auto)_1fr] items-center gap-4 border-b border-border-subtle px-2.5 last:border-b-0">
              <span className="font-mono text-[11px] text-text-muted">{mapping.extension}</span>
              <span className="truncate text-xs text-text-faint">{mapping.language}</span>
            </div>)}
          </div> : <p className="text-xs text-danger">No valid extension mappings.</p>}
          {item.conflicts.length > 0 ? <p className="mt-2 text-xs leading-5 text-warn">
            Conflicts: {item.conflicts.join(", ")}. ccstack does not predict a winner because plugin load order is not stable.
          </p> : null}
        </Section>

        <Section title="Runtime">
          <KeyValue label="Transport" value={configuration.transport} />
          <KeyValue label="Command" value={configuration.command ?? "Missing"} mono />
          {configuration.args.length ? <KeyValue label="Arguments" value={configuration.args.join(" ")} mono /> : null}
          <KeyValue label="Diagnostics" value={configuration.diagnostics === false ? "Navigation only · context injection off" : "Injected into Claude context"} />
          <KeyValue label="Restart on crash" value={configuration.restartOnCrash === false ? "No" : "Yes (default)"} />
          {configuration.maxRestarts !== undefined ? <KeyValue label="Max restarts" value={configuration.maxRestarts} /> : null}
          {configuration.startupTimeout !== undefined ? <KeyValue label="Startup timeout" value={`${configuration.startupTimeout} ms`} /> : null}
          {configuration.shutdownTimeout !== undefined ? <KeyValue label="Shutdown timeout" value={`${configuration.shutdownTimeout} ms`} /> : null}
          {configuration.workspaceFolder ? <KeyValue label="Workspace" value={configuration.workspaceFolder} mono /> : null}
        </Section>

        <Section title="Configuration">
          <KeyValue label="Environment" value={configuration.envKeys.length ? `${configuration.envKeys.length} named ${configuration.envKeys.join(", ")}` : "None declared"} mono={configuration.envKeys.length > 0} />
          <KeyValue label="Initialize options" value={configuration.hasInitializationOptions ? "Configured · values hidden" : "Not configured"} />
          <KeyValue label="Server settings" value={configuration.hasSettings ? "Configured · values hidden" : "Not configured"} />
          <p className="mt-2 text-[11px] leading-4 text-text-faint">Values that may contain secrets are intentionally excluded from this inventory.</p>
        </Section>

        {item.diagnostics.length > 0 ? <Section title="Diagnostics">
          <div className="space-y-2">{item.diagnostics.map((diagnostic, index) => <div key={`${diagnostic.code}:${index}`}
            className={`rounded-control border px-3 py-2 text-xs leading-5 ${diagnostic.severity === "error" ? "border-danger/30 text-danger" : diagnostic.severity === "warning" ? "border-warn/30 text-warn" : "border-border-subtle text-text-faint"}`}>
            {diagnostic.message}
          </div>)}</div>
        </Section> : null}

        <Section title="Plugin">
          <KeyValue label="Name" value={item.pluginDisplayName} />
          <KeyValue label="Marketplace" value={item.marketplace} />
          <KeyValue label="Scope" value={scopeLabel(item.installScope)} />
          <KeyValue label="State source" value={provenanceLabel(item.winningSource)} />
          {item.pluginDescription ? <p className="mt-2 text-xs leading-5 text-text-faint">{item.pluginDescription}</p> : null}
          <button type="button" onClick={() => onNavigate("Plugins")}
            className="touch-control mt-3 flex min-h-11 w-full items-center gap-3 rounded-control border border-border px-3.5 py-2 text-left text-xs text-text-muted transition-transform duration-150 hover:bg-bg-hover active:scale-[0.99]">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><ExternalLink size={14} /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium text-text">Manage plugin</span>
              <span className="mt-0.5 block text-[11px] leading-4 text-text-faint">Update, uninstall, or review every component on the Plugins page</span></span>
            <ChevronRight size={14} className="shrink-0 text-text-faint" />
          </button>
        </Section>

        <Section title="Source">
          {item.authoredByCcstack ? <div className="mb-3 rounded-control border border-ok/20 bg-ok/5 px-3 py-2 text-[11px] leading-4 text-text-muted">
            Authored by ccstack. The editable source is kept separately from Claude’s derived installation cache.
          </div> : null}
          <KeyValue label="Definition" value={sourceKindLabel(item.sourceKind)} />
          <KeyValue label="Writable" value={item.authoredByCcstack ? "Yes · authored source" : "No · plugin installation cache"} />
          {[...(item.authoredSourcePath ? [item.authoredSourcePath] : []), item.sourcePath, item.installPath].map((path, index) => <div key={path}
            className="mt-2 flex items-start gap-2 rounded-control border border-border-subtle px-2.5 py-2">
            <span className="min-w-0 flex-1 break-all font-mono text-[11px] leading-4 text-text-faint">{path}</span>
            <button type="button" aria-label={`Copy ${item.authoredSourcePath && index === 0 ? "authored source" : index === (item.authoredSourcePath ? 1 : 0) ? "definition" : "install"} path`}
              onClick={() => void navigator.clipboard?.writeText(path)}
              className="touch-overlay-target shrink-0 text-text-faint hover:text-text"><Copy size={13} /></button>
          </div>)}
          <p className="mt-2 text-[11px] leading-4 text-text-faint">{item.authoredByCcstack
            ? "Claude still loads the installed cache. A future edit flow will refresh that cache after changing the authored source."
            : "Editing cached plugin files would be overwritten by an update. Author or update the plugin instead."}</p>
        </Section>
      </div>
      <div className="flex h-[30px] flex-none items-center gap-2.5 border-t border-border-subtle px-4 text-xs text-text-faint">
        <span className={`h-1.5 w-1.5 rounded-full ${statusTone}`} />
        <span className="shrink-0 whitespace-nowrap">{item.authoredByCcstack ? "ccstack-authored plugin" : "plugin-owned definition"}</span>
        <span className="ml-auto truncate">new session</span>
      </div>
    </aside>
  </div>;
}

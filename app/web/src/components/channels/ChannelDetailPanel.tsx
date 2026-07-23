import { Copy, ExternalLink, KeyRound, Pencil, ShieldAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import type { ChannelListItem } from "../../lib/channels-api";
import { ConnectionToggle } from "../connections/ConnectionToggle";
import { PanelSash } from "../skills/PanelSash";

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

function scopeLabel(scope: ChannelListItem["installScope"]) {
  if (scope === "user") return "Global · User";
  if (scope === "managed") return "Global · Managed";
  if (scope === "project") return "Project · shared";
  return "Local · private";
}

export function ChannelDetailPanel({ item, policyEnabled, onToggle, onEdit, onNavigate, onClose }: {
  item: ChannelListItem;
  policyEnabled?: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onNavigate: (label: string) => void;
  onClose: () => void;
}) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const statusTone = !item.valid ? "bg-danger" : item.allowlistState === "blocked" || policyEnabled === false ? "bg-warn" : "bg-ok";

  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle"
      data-hairline-left aria-label={`${item.displayName} channel details`}>
      <div className="flex min-h-11 flex-none items-center gap-2 border-b border-border-subtle pl-4 pr-3">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-bg-active font-mono text-[8px] text-text-muted">ch</span>
        <span className="min-w-0 flex-1 truncate font-medium text-text">{item.displayName}</span>
        <button type="button" aria-label="Copy launch command" title="Copy launch command"
          onClick={() => void navigator.clipboard?.writeText(item.launchCommand)}
          className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover hover:text-text active:scale-[0.97]"><Copy size={14} /></button>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover hover:text-text active:scale-[0.97]"><X size={14} /></button>
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="border-b border-border-subtle bg-bg-raised px-4 py-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-mono text-[12px] text-text">{item.server}</div>
              <p className="mt-1 text-xs leading-5 text-text-faint">{item.pluginDescription ?? item.pluginDisplayName}</p>
            </div>
            <span className="shrink-0 rounded border border-border px-2 py-0.5 text-[11px] text-text-muted">{scopeLabel(item.installScope)}</span>
          </div>
        </div>

        <Section title="Availability">
          <div className="flex items-center gap-3">
            <ConnectionToggle enabled={item.effectiveEnabled} pluginName={item.pluginDisplayName}
              reason={item.canToggle ? undefined : item.toggleReason}
              onToggle={item.canToggle ? onToggle : undefined} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text">{item.effectiveEnabled ? "Plugin enabled" : "Plugin disabled"}</div>
              <p className="mt-0.5 text-[11px] leading-4 text-text-faint">This controls the whole plugin. It does not add the channel to a running Claude session.</p>
            </div>
          </div>
          <div className="mt-2.5 rounded-control border border-border-subtle px-3 py-2 text-[11px] leading-4 text-text-faint">
            Channel selection is a launch flag, not persistent configuration. Start a new session with the command below.
          </div>
        </Section>

        <Section title="Launch">
          <div className="flex items-start gap-2 rounded-control border border-border-subtle bg-bg-app px-2.5 py-2">
            <code className="min-w-0 flex-1 break-all font-mono text-[11px] leading-5 text-text-muted">{item.launchCommand}</code>
            <button type="button" aria-label="Copy launch command" onClick={() => void navigator.clipboard?.writeText(item.launchCommand)}
              className="touch-overlay-target shrink-0 text-text-faint hover:text-text"><Copy size={13} /></button>
          </div>
          <p className="mt-2 text-[11px] leading-4 text-text-faint">Events arrive only while that Claude process remains open.</p>
        </Section>

        <Section title="Readiness">
          <KeyValue label="Server binding" value={item.serverJoinResolves ? "Matches plugin MCP server" : "Missing MCP server"} />
          <KeyValue label="Plugin" value={item.effectiveEnabled ? "Enabled" : "Disabled"} />
          <KeyValue label="Org gate" value={policyEnabled === false ? "Blocked by policy" : policyEnabled === true ? "Allowed by policy" : "No explicit policy value"} />
          <KeyValue label="Allowlist" value={item.allowlistState === "default" ? "Anthropic default" : item.allowlistState === "allowed" ? "Explicitly allowed" : "Blocked"} />
          {(policyEnabled === false || item.allowlistState === "blocked") ? <div className="mt-2 flex gap-2 rounded-control border border-warn/20 bg-warn/5 px-3 py-2 text-[11px] leading-4 text-text-muted">
            <ShieldAlert size={13} className="mt-0.5 shrink-0 text-warn" />
            The MCP server may still connect and expose tools while inbound channel events are silently dropped.
          </div> : null}
        </Section>

        <Section title="Configuration prompts">
          {item.configFields.length ? <div className="overflow-hidden rounded-control border border-border-subtle">
            {item.configFields.map((field) => <div key={field.key}
              className="flex min-h-9 items-center gap-3 border-b border-border-subtle px-2.5 last:border-b-0">
              <KeyRound size={13} className={field.sensitive ? "text-warn" : "text-text-faint"} />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text-muted">{field.key}</span>
              <span className="text-[11px] text-text-faint">{field.sensitive ? "Sensitive" : field.type}</span>
            </div>)}
          </div> : <p className="text-xs text-text-faint">No user configuration prompts declared.</p>}
          <p className="mt-2 text-[11px] leading-4 text-text-faint">ccstack shows field names and metadata only. Credential values are never read or displayed.</p>
        </Section>

        {item.diagnostics.length ? <Section title="Diagnostics">
          <div className="space-y-2">{item.diagnostics.map((diagnostic, index) =>
            <div key={`${diagnostic.code}:${index}`}
              className={`rounded-control border px-3 py-2 text-xs leading-5 ${diagnostic.severity === "error" ? "border-danger/30 text-danger" : diagnostic.severity === "warning" ? "border-warn/30 text-warn" : "border-border-subtle text-text-faint"}`}>
              {diagnostic.message}
            </div>)}</div>
        </Section> : null}

        <Section title="Management">
          {item.authoredByCcstack ? <button type="button" onClick={onEdit}
            className="touch-control flex min-h-11 w-full items-center gap-3 rounded-control border border-border px-3.5 py-2 text-left text-xs text-text-muted hover:bg-bg-hover active:scale-[0.99]">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-bg-active"><Pencil size={14} /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium text-text">Edit authored channel</span>
              <span className="mt-0.5 block text-[11px] leading-4 text-text-faint">Review the manifest diff, validate the plugin, then refresh its installed cache</span></span>
          </button> : <div className="rounded-control border border-border-subtle px-3 py-2 text-[11px] leading-4 text-text-faint">
            Installed plugin manifests are read-only. Update the authoring source or plugin instead.
          </div>}
          <button type="button" onClick={() => onNavigate("Plugins")}
            className="touch-control mt-2 flex min-h-11 w-full items-center gap-3 rounded-control border border-border px-3.5 py-2 text-left text-xs text-text-muted hover:bg-bg-hover active:scale-[0.99]">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-bg-active"><ExternalLink size={14} /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium text-text">Manage or remove plugin</span>
              <span className="mt-0.5 block text-[11px] leading-4 text-text-faint">Update, uninstall, or review every component owned by {item.pluginDisplayName}</span></span>
          </button>
        </Section>

        <Section title="Source">
          <KeyValue label="Plugin" value={item.pluginId} mono />
          <KeyValue label="Definition" value="Plugin manifest · channels[]" />
          <KeyValue label="Writable" value={item.authoredByCcstack ? "Yes · ccstack-authored source" : "No · plugin-owned cache"} />
          {[...(item.authoredSourcePath ? [item.authoredSourcePath] : []), item.sourcePath].map((path) =>
            <div key={path} className="mt-2 flex items-start gap-2 rounded-control border border-border-subtle px-2.5 py-2">
              <span className="min-w-0 flex-1 break-all font-mono text-[11px] leading-4 text-text-faint">{path}</span>
              <button type="button" aria-label="Copy source path" onClick={() => void navigator.clipboard?.writeText(path)}
                className="touch-overlay-target shrink-0 text-text-faint hover:text-text"><Copy size={13} /></button>
            </div>)}
        </Section>
      </div>
      <div className="flex h-[30px] flex-none items-center gap-2.5 border-t border-border-subtle px-4 text-xs text-text-faint">
        <span className={`h-1.5 w-1.5 rounded-full ${statusTone}`} />
        <span>{item.valid ? "channel declaration ready" : "channel declaration invalid"}</span>
        <span className="ml-auto">launch flag</span>
      </div>
    </aside>
  </div>;
}

import { Copy, X } from "lucide-react";
import type { ReactNode } from "react";
import type { McpServerListItem, RedactedEntry } from "../../lib/mcp-api";
import { usePanelWidth, shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";
import { PanelSash } from "../skills/PanelSash";

function accessLabel(item: McpServerListItem) {
  if (item.access === "approved") return "Approved";
  if (item.access === "rejected") return "Rejected";
  if (item.access === "pending") return "Pending review";
  return "Not gated";
}

function resolutionLabel(item: McpServerListItem) {
  return item.resolution.split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");
}

function authLabel(item: McpServerListItem) {
  if (item.auth === "needs-auth") return "Needs authentication";
  if (item.auth === "configured") return "Authentication configured";
  if (item.auth === "not-required") return "No authentication configured";
  return "Authentication unknown";
}

function FieldRows({ entries, empty }: { entries?: RedactedEntry[]; empty: string }) {
  if (!entries?.length) return <p className="text-xs text-text-faint">{empty}</p>;
  return <div className="overflow-hidden rounded-control border border-border-subtle">{entries.map((entry) => <div key={entry.key}
    className="flex min-h-8 items-center gap-3 border-b border-border-subtle px-2.5 last:border-b-0">
    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text-muted">{entry.key}</span>
    <span className="shrink-0 text-[11px] text-text-faint">{entry.valueKind === "environment-reference" ? "environment reference" : entry.valueKind === "empty" ? "empty" : "configured · hidden"}</span>
  </div>)}</div>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="border-b border-border-subtle px-4 py-4">
    <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">{title}</h3>
    {children}
  </section>;
}

function KeyValue({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return <div className="flex min-h-7 items-start gap-4 text-xs">
    <span className="w-28 shrink-0 text-text-faint">{label}</span>
    <span className={`min-w-0 flex-1 break-words text-text-muted ${mono ? "font-mono text-[11px]" : ""}`}>{value}</span>
  </div>;
}

export function McpDetailPanel({ item, onClose }: { item: McpServerListItem; onClose: () => void }) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const definition = item.safeDefinition;
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left aria-label={`${item.name} MCP server details`}>
      <div className="flex min-h-11 flex-none items-center gap-2 border-b border-border-subtle pl-4 pr-3">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-bg-active font-mono text-[8px] text-text-muted">mcp</span>
        <span className="min-w-0 flex-1 truncate font-medium text-text">{item.name}</span>
        <button type="button" aria-label="Copy MCP identifier" title="Copy identifier" onClick={() => void navigator.clipboard?.writeText(item.registeredName)}
          className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-7 w-7 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><Copy size={14} /></span>
        </button>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-7 w-7 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><X size={14} /></span>
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-border-subtle bg-bg-raised px-4 py-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-[12px] text-text" title={item.registeredName}>{item.registeredName}</div>
              <div className="mt-1 text-xs leading-4 text-text-faint">{item.endpointLabel}</div>
            </div>
            <span className="shrink-0 rounded border border-border px-2 py-0.5 text-[11px] text-text-muted">{item.source.label}</span>
          </div>
        </div>

        <Section title="Resolution">
          <KeyValue label="Status" value={resolutionLabel(item)} />
          <KeyValue label="Access" value={accessLabel(item)} />
          <KeyValue label="Source" value={item.source.kind === "plugin" ? `Plugin · ${item.source.label}` : item.source.label} />
          {item.shadowedBy ? <KeyValue label="Winning source" value={item.shadowedBy.label} /> : null}
          <KeyValue label="Effect" value={item.effectTiming === "reload-plugins" ? "/reload-plugins" : "New Claude session"} />
          {item.approvalOpinions.map((opinion) => <KeyValue key={`${opinion.source}:${opinion.state}`} label="Approval source" value={`${opinion.source} · ${opinion.state}`} />)}
        </Section>

        <Section title="Connection">
          <KeyValue label="Health" value="Not checked" />
          <p className="mt-1 text-xs leading-5 text-text-faint">ccstack does not probe connections automatically. A check would start configured subprocesses and make network requests.</p>
        </Section>

        <Section title="Transport">
          <KeyValue label="Type" value={definition.type} />
          {definition.command ? <KeyValue label="Command" value={definition.command} mono /> : null}
          {definition.args?.length ? <KeyValue label="Arguments" value={definition.args.join(" ")} mono /> : null}
          {definition.url !== undefined ? <KeyValue label="URL" value={definition.url || "Not configured"} mono /> : null}
          {definition.timeout !== undefined ? <KeyValue label="Timeout" value={`${definition.timeout} ms`} /> : null}
          <KeyValue label="Always load" value={definition.alwaysLoad === true ? "Yes" : definition.alwaysLoad === false ? "No" : "Default"} />
          {definition.headersHelper ? <KeyValue label="Headers helper" value="Configured · command hidden" /> : null}
          {definition.unknownFields.length ? <KeyValue label="Other fields" value={definition.unknownFields.join(", ")} mono /> : null}
        </Section>

        <Section title="Authentication">
          <KeyValue label="State" value={authLabel(item)} />
          {definition.oauthFields?.length ? <KeyValue label="OAuth fields" value={definition.oauthFields.join(", ")} mono /> : null}
          {item.hardcodedSecretFields.length ? <div className="mt-2 rounded-control border border-warn/30 bg-warn/5 px-3 py-2 text-xs leading-5 text-warn">Possible literal credentials: {item.hardcodedSecretFields.join(", ")}. Values are hidden from this UI.</div> : null}
        </Section>

        <Section title="Environment">
          <FieldRows entries={definition.env} empty="No environment entries declared." />
        </Section>
        <Section title="Headers">
          <FieldRows entries={definition.headers} empty="No static headers declared." />
        </Section>

        {item.diagnostics.length ? <Section title="Diagnostics">
          <div className="space-y-2">{item.diagnostics.map((diagnostic, index) => <div key={`${diagnostic.code}:${index}`}
            className={`rounded-control border px-3 py-2 text-xs leading-5 ${diagnostic.severity === "error" ? "border-danger/30 text-danger" : diagnostic.severity === "warning" ? "border-warn/30 text-warn" : "border-border-subtle text-text-faint"}`}>
            {diagnostic.message}
          </div>)}</div>
        </Section> : null}

        <Section title="Source">
          <KeyValue label="Scope" value={item.source.kind} />
          <KeyValue label="Writable" value={item.source.readOnly ? "No · managed by Claude or its owner" : "Project .mcp.json only"} />
          {item.source.path ? <div className="mt-2 flex items-start gap-2 rounded-control border border-border-subtle px-2.5 py-2">
            <span className="min-w-0 flex-1 break-all font-mono text-[11px] leading-4 text-text-faint">{item.source.path}</span>
            <button type="button" aria-label="Copy source path" onClick={() => void navigator.clipboard?.writeText(item.source.path!)} className="touch-overlay-target shrink-0 text-text-faint hover:text-text"><Copy size={13} /></button>
          </div> : null}
        </Section>
      </div>
      <div className="flex h-[30px] flex-none items-center gap-2.5 border-t border-border-subtle px-4 text-xs text-text-faint">
        <span className={`h-1.5 w-1.5 rounded-full ${item.resolution === "invalid" ? "bg-danger" : item.resolution === "effective" ? "bg-ok" : "bg-warn"}`} />
        <span className="shrink-0 whitespace-nowrap">read-only inventory</span>
        <span className="ml-auto truncate">{item.effectTiming === "reload-plugins" ? "/reload-plugins" : "new session"}</span>
      </div>
    </aside>
  </div>;
}

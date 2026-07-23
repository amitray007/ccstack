import { Ban, CheckCircle2, CircleAlert, Clock3, Layers3, LockKeyhole, PlugZap, ShieldX } from "lucide-react";
import type { McpServerListItem } from "../../lib/mcp-api";
import { MiddleTruncate } from "../MiddleTruncate";
import { OverflowMenu } from "../skills/OverflowMenu";
import { Popover } from "../skills/Popover";
import { McpToggle } from "./McpToggle";

function resolutionLabel(item: McpServerListItem) {
  if (item.resolution === "effective") return "Effective";
  if (item.resolution === "shadowed") return "Shadowed";
  if (item.resolution === "policy-blocked") return "Policy blocked";
  if (item.resolution === "suppressed-by-managed") return "Suppressed by managed policy";
  return "Invalid";
}

function accessLabel(access: McpServerListItem["access"]) {
  if (access === "approved") return "Approved";
  if (access === "rejected") return "Rejected";
  if (access === "pending") return "Pending review";
  return "Not gated";
}

function transportLabel(transport: McpServerListItem["transport"]) {
  if (transport === "http") return "HTTP";
  if (transport === "sse") return "SSE";
  if (transport === "ws") return "WebSocket";
  if (transport === "connector") return "Connector";
  if (transport === "stdio") return "stdio";
  return "Unknown";
}

function resolutionIcon(item: McpServerListItem) {
  if (item.resolution === "invalid") return <CircleAlert size={14} />;
  if (item.resolution === "policy-blocked") return <ShieldX size={14} />;
  if (item.resolution === "suppressed-by-managed") return <LockKeyhole size={14} />;
  if (item.resolution === "shadowed") return <Layers3 size={14} />;
  if (item.access === "rejected") return <Ban size={14} />;
  if (item.access === "pending") return <Clock3 size={14} />;
  return item.transport === "connector" ? <PlugZap size={14} /> : <CheckCircle2 size={14} />;
}

function resolutionTone(item: McpServerListItem) {
  if (item.resolution === "invalid") return "text-danger";
  if (item.resolution === "policy-blocked" || item.access === "rejected" || item.access === "pending") return "text-warn";
  return item.effective ? "text-text-muted" : "text-text-faint";
}

export function McpRow({ item, selected, focused, onSelect, onFocus, onToggle, rowRef }: {
  item: McpServerListItem;
  selected: boolean;
  focused: boolean;
  onSelect: () => void;
  onFocus: () => void;
  onToggle: () => void;
  rowRef?: (element: HTMLDivElement | null) => void;
}) {
  return <div ref={rowRef} role="listitem" aria-current={selected ? "true" : undefined}
    tabIndex={focused ? 0 : -1} data-capability-row={item.id} onClick={onSelect} onFocus={onFocus}
    className={["mcp-grid relative grid min-h-12 cursor-pointer items-center border-b border-border-subtle py-1 pl-3 pr-2 last:border-b-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus", selected ? "bg-bg-active" : "hover:bg-bg-hover"].join(" ")}>
    {selected ? <span className="absolute bottom-1.5 left-0 top-1.5 w-0.5 rounded-sm bg-text" /> : null}
    <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
      <McpToggle enabled={item.enablement.enabled}
        reason={item.enablement.canToggle ? undefined : item.enablement.reason}
        onToggle={item.enablement.canToggle ? onToggle : undefined} />
    </span>
    <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
      <Popover ariaLabel={`${item.name} resolution details`} trigger={
        <span className={`touch-icon-target flex h-7 w-7 items-center justify-center rounded-control ${resolutionTone(item)}`}>
          {resolutionIcon(item)}
        </span>
      }>
        <div className="flex max-w-[320px] flex-col gap-1.5">
          <div className="font-medium text-text">{resolutionLabel(item)}</div>
          <div>{item.effective ? "This definition is eligible to load in a new session." : item.shadowedBy ? `${item.shadowedBy.label} supplies the winning definition.` : "This definition is not eligible to load."}</div>
          <div><span className="text-text-muted">Access:</span> {accessLabel(item.access)}</div>
          {item.diagnostics[0] ? <div className={item.diagnostics[0].severity === "error" ? "text-danger" : item.diagnostics[0].severity === "warning" ? "text-warn" : ""}>{item.diagnostics[0].message}</div> : null}
        </div>
      </Popover>
    </span>
    <span className="mcp-primary-column flex min-w-0 flex-col overflow-hidden py-0.5">
      <span className="min-w-0 text-ui font-medium text-text"><MiddleTruncate value={item.name} max={54} className="min-w-0 overflow-hidden text-ellipsis" /></span>
      <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[11px] leading-4 text-text-faint" title={item.endpointLabel}>{item.endpointLabel}</span>
      <span className="mcp-compact-meta hidden text-[11px] text-text-faint">{transportLabel(item.transport)}</span>
    </span>
    <span className="mcp-transport-column truncate text-xs text-text-faint">{transportLabel(item.transport)}</span>
    <span className={`mcp-access-column truncate text-xs ${item.access === "pending" || item.access === "rejected" ? "text-warn" : "text-text-faint"}`}>{accessLabel(item.access)}</span>
    <span className="mcp-connection-column truncate text-xs text-text-faint">Not checked</span>
    <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
      <OverflowMenu items={[
        { key: "open", label: selected ? "Close panel" : "Open panel", onSelect },
        ...(item.enablement.canToggle ? [{
          key: "toggle",
          label: item.enablement.enabled ? "Disable" : "Enable",
          onSelect: onToggle,
        }] : []),
        { key: "copy", label: "Copy identifier", onSelect: () => void navigator.clipboard?.writeText(item.registeredName) },
      ]} ariaLabel={`${item.name} actions`} tabIndex={focused ? 0 : -1} />
    </span>
  </div>;
}

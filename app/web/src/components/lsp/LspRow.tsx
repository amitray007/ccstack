import { CheckCircle2, CircleAlert, CircleHelp, TriangleAlert } from "lucide-react";
import type { LspServerListItem } from "../../lib/lsp-api";
import { MiddleTruncate } from "../MiddleTruncate";
import { OverflowMenu } from "../skills/OverflowMenu";
import { Popover } from "../skills/Popover";
import { LspToggle } from "./LspToggle";

function commandLabel(item: LspServerListItem) {
  return [item.configuration.command ?? "No command", ...item.configuration.args].join(" ");
}

function coverageLabel(item: LspServerListItem) {
  const languages = [...new Set(item.configuration.extensions.map((mapping) => mapping.language))];
  if (languages.length === 0) return "No mappings";
  const visible = languages.slice(0, 2).join(", ");
  return languages.length > 2 ? `${visible} +${languages.length - 2}` : visible;
}

function binaryLabel(item: LspServerListItem) {
  if (!item.valid) return "Invalid config";
  if (item.binary.status === "available") return "Available";
  if (item.binary.status === "missing") return "Missing";
  return "Unresolved";
}

function healthTone(item: LspServerListItem) {
  if (!item.valid || item.binary.status === "missing") return "text-danger";
  if (item.conflicts.length > 0) return "text-warn";
  return item.binary.status === "available" ? "text-text-muted" : "text-text-faint";
}

function healthIcon(item: LspServerListItem) {
  if (!item.valid || item.binary.status === "missing") return <CircleAlert size={14} />;
  if (item.conflicts.length > 0) return <TriangleAlert size={14} />;
  if (item.binary.status === "available") return <CheckCircle2 size={14} />;
  return <CircleHelp size={14} />;
}

export function LspRow({ item, selected, focused, onSelect, onFocus, onToggle, rowRef }: {
  item: LspServerListItem;
  selected: boolean;
  focused: boolean;
  onSelect: () => void;
  onFocus: () => void;
  onToggle: () => void;
  rowRef?: (element: HTMLDivElement | null) => void;
}) {
  const firstDiagnostic = item.diagnostics[0];
  return <div ref={rowRef} role="listitem" aria-current={selected ? "true" : undefined}
    tabIndex={focused ? 0 : -1} data-capability-row={item.id} onClick={onSelect} onFocus={onFocus}
    className={["lsp-grid relative grid min-h-12 cursor-pointer items-center border-b border-border-subtle py-1 pl-3 pr-2 last:border-b-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus", selected ? "bg-bg-active" : "hover:bg-bg-hover"].join(" ")}>
    {selected ? <span className="absolute bottom-1.5 left-0 top-1.5 w-0.5 rounded-sm bg-text" /> : null}
    <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
      <LspToggle enabled={item.effectiveEnabled} pluginName={item.pluginDisplayName}
        reason={item.canToggle ? undefined : item.toggleReason}
        onToggle={item.canToggle ? onToggle : undefined} />
    </span>
    <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
      <Popover ariaLabel={`${item.name} health details`} trigger={
        <span className={`touch-icon-target flex h-7 w-7 items-center justify-center rounded-control ${healthTone(item)}`}>
          {healthIcon(item)}
        </span>
      }>
        <div className="flex max-w-[320px] flex-col gap-1.5">
          <div className="font-medium text-text">{binaryLabel(item)}</div>
          <div>{item.effectiveEnabled ? "The plugin is enabled for new Claude sessions." : "The whole plugin is disabled in this scope."}</div>
          {item.binary.path ? <div className="break-all font-mono text-[11px]">{item.binary.path}</div> : null}
          {item.binary.reason ? <div>{item.binary.reason}</div> : null}
          {firstDiagnostic ? <div className={firstDiagnostic.severity === "error" ? "text-danger" : firstDiagnostic.severity === "warning" ? "text-warn" : ""}>{firstDiagnostic.message}</div> : null}
        </div>
      </Popover>
    </span>
    <span className="lsp-primary-column flex min-w-0 flex-col overflow-hidden py-0.5">
      <span className="flex min-w-0 items-center gap-1.5 text-ui font-medium text-text">
        <MiddleTruncate value={item.name} max={54} className="min-w-0 overflow-hidden text-ellipsis" />
        {item.authoredByCcstack ? <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[9px] font-normal uppercase tracking-wide text-text-faint">Custom</span> : null}
      </span>
      <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[11px] leading-4 text-text-faint" title={commandLabel(item)}>{commandLabel(item)}</span>
      <span className="lsp-compact-meta hidden text-[11px] text-text-faint">{coverageLabel(item)}</span>
    </span>
    <span className="lsp-languages-column min-w-0 truncate pr-4 text-xs text-text-faint" title={item.configuration.extensions.map((mapping) => `${mapping.extension} → ${mapping.language}`).join(", ")}>
      {coverageLabel(item)}
    </span>
    <span className={`lsp-binary-column truncate text-xs ${item.binary.status === "missing" || !item.valid ? "text-danger" : item.conflicts.length ? "text-warn" : "text-text-faint"}`}>
      {binaryLabel(item)}
    </span>
    <span className="lsp-plugin-column min-w-0 truncate pr-3 text-xs text-text-faint" title={item.pluginId}>{item.pluginDisplayName}</span>
    <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
      <OverflowMenu items={[
        { key: "open", label: selected ? "Close panel" : "Open panel", onSelect },
        ...(item.canToggle ? [{
          key: "toggle",
          label: item.effectiveEnabled ? "Disable whole plugin" : "Enable whole plugin",
          onSelect: onToggle,
        }] : []),
        { key: "copy", label: "Copy plugin identifier", onSelect: () => void navigator.clipboard?.writeText(item.pluginId) },
      ]} ariaLabel={`${item.name} actions`} tabIndex={focused ? 0 : -1} />
    </span>
  </div>;
}

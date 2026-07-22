import { AlertTriangle, CheckCircle2, CircleAlert, FileWarning, FolderTree } from "lucide-react";
import type { WorkflowListItem } from "../../lib/workflows-api";
import { MiddleTruncate } from "../MiddleTruncate";
import { OverflowMenu } from "../skills/OverflowMenu";
import { Popover } from "../skills/Popover";

function statusLabel(status: WorkflowListItem["status"]) {
  if (status === "loaded") return "Loaded";
  if (status === "nested") return "Nested";
  if (status === "near-miss") return "Not loaded";
  if (status === "oversize") return "Too large";
  return "Invalid";
}

export function WorkflowRow({ item, selected, focused, onSelect, onFocus, rowRef }: {
  item: WorkflowListItem;
  selected: boolean;
  focused: boolean;
  onSelect: () => void;
  onFocus: () => void;
  rowRef?: (element: HTMLDivElement | null) => void;
}) {
  const tone = item.severity === "error" ? "text-danger" : item.severity === "warning" ? "text-warn" : "text-text-faint";
  const stateIcon = item.status === "nested" ? <FolderTree size={14} />
    : item.severity === "error" ? <CircleAlert size={14} />
      : item.severity === "warning" ? item.status === "near-miss" ? <FileWarning size={14} /> : <AlertTriangle size={14} />
        : <CheckCircle2 size={14} />;
  return <div ref={rowRef} role="listitem" aria-current={selected ? "true" : undefined}
    tabIndex={focused ? 0 : -1} data-capability-row={item.surface.path} onClick={onSelect} onFocus={onFocus}
    className={["workflow-grid relative grid min-h-11 cursor-pointer items-center border-b border-border-subtle py-1 pl-3 pr-2 last:border-b-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus", selected ? "bg-bg-active" : "hover:bg-bg-hover"].join(" ")}>
    {selected ? <span className="absolute bottom-1.5 left-0 top-1.5 w-0.5 rounded-sm bg-text" /> : null}
    <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
      <Popover ariaLabel={`${item.invocationName} load details`} trigger={
        <span className={`touch-icon-target flex h-7 w-7 items-center justify-center rounded-control ${tone}`}>
          {stateIcon}
        </span>
      }>
        <div className="flex max-w-[300px] flex-col gap-1.5">
          <div className="font-medium text-text">{statusLabel(item.status)}</div>
          <div>{item.diagnostic ?? "Claude Code can load this workflow in a new session."}</div>
          {item.duplicatePaths.length > 0 ? <div className="text-warn">This name is declared by {item.duplicatePaths.length + 1} files in the same source. Claude's winner is ambiguous.</div> : null}
          {item.nameDiffersFromFile ? <div><span className="font-mono">meta.name</span> differs from <span className="font-mono">{item.fileName}</span>; the metadata name controls invocation.</div> : null}
        </div>
      </Popover>
    </span>
    <span className="workflow-primary-column flex min-w-0 flex-col overflow-hidden py-0.5">
      <span className="flex min-w-0 items-center gap-1.5 text-ui font-medium text-text">
        <span className="text-text-faint">/</span><MiddleTruncate value={item.invocationName} max={54} className="min-w-0 overflow-hidden text-ellipsis" />
      </span>
      <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-xs leading-4 text-text-faint">
        {item.meta.description ?? item.diagnostic ?? item.fileName}
      </span>
    </span>
    <span className="workflow-phases-column text-center text-xs tabular-nums text-text-faint">{item.meta.phases.length || "—"}</span>
    <span className={`truncate text-xs ${tone}`}>{statusLabel(item.status)}</span>
    <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
      <OverflowMenu items={[{ key: "open", label: selected ? "Close panel" : "Open panel", onSelect }]} ariaLabel={`${item.invocationName} actions`} tabIndex={focused ? 0 : -1} />
    </span>
  </div>;
}

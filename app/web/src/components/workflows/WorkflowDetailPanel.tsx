import { useState } from "react";
import { Copy, WrapText, X } from "lucide-react";
import type { WorkflowListItem } from "../../lib/workflows-api";
import { useWorkflowContent } from "../../hooks/useWorkflowContent";
import { usePanelWidth, shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";
import { CodeEditor } from "../skills/CodeEditor";
import { PanelSash } from "../skills/PanelSash";

function sourceLabel(item: WorkflowListItem) {
  if (item.source.kind === "personal") return "Personal";
  if (item.source.kind === "project") return item.source.label;
  return item.source.pluginName;
}

function statusLabel(item: WorkflowListItem) {
  if (item.status === "nested") return "nested · not loaded";
  return item.status;
}

function statusTone(item: WorkflowListItem) {
  if (item.severity === "error") return "border-danger/40 text-danger";
  if (item.severity === "warning") return "border-warn/40 text-warn";
  return "border-border text-text-muted";
}

export function WorkflowDetailPanel({ item, onClose }: { item: WorkflowListItem; onClose: () => void }) {
  const panel = usePanelWidth();
  const content = useWorkflowContent(item.surface.path);
  const [wrap, setWrap] = useState(false);
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left aria-label={`${item.invocationName} workflow source`}>
      <div className="flex min-h-11 flex-none items-center gap-2 border-b border-border-subtle pl-4 pr-3">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-bg-active font-mono text-[8px] text-text-muted">wf</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={item.surface.path}>
          <span className="text-text-faint">{sourceLabel(item)}/</span><span className="text-text">{item.fileName}</span>
        </span>
        <button type="button" aria-pressed={wrap} aria-label={wrap ? "Disable text wrapping" : "Wrap long lines"}
          onClick={() => setWrap((value) => !value)} className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className={`flex h-7 w-7 items-center justify-center rounded-control group-focus-visible:ring-2 group-focus-visible:ring-focus ${wrap ? "bg-bg-active text-text" : "text-text-faint group-hover:bg-bg-hover group-hover:text-text"}`}><WrapText size={14} /></span>
        </button>
        <button type="button" aria-label="Copy workflow path" title="Copy path" onClick={() => void navigator.clipboard?.writeText(item.surface.path)}
          className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-7 w-7 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><Copy size={14} /></span>
        </button>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-7 w-7 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><X size={14} /></span>
        </button>
      </div>
      <div className="flex-none border-b border-border-subtle bg-bg-raised px-4 py-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-ui font-medium text-text">/{item.invocationName}</div>
            <div className="mt-0.5 text-xs leading-4 text-text-faint">{item.meta.description ?? item.diagnostic ?? "Workflow metadata could not be read."}</div>
          </div>
          <span className={`shrink-0 rounded border px-2 py-0.5 text-[11px] ${statusTone(item)}`}>
            {statusLabel(item)}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-text-faint">
          <span>{item.meta.phases.length} phase{item.meta.phases.length === 1 ? "" : "s"}</span>
          <span>{Math.ceil(item.sizeBytes / 1024)} KiB / 512 KiB</span>
          <span>takes effect next session</span>
          {item.nameDiffersFromFile ? <span className="text-warn">name differs from filename</span> : null}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-bg-app">
        {content.isLoading ? <div className="p-4 text-xs text-text-faint">Loading workflow source…</div>
          : content.isError ? <div className="p-4 text-xs text-danger">Could not load workflow source.</div>
            : <CodeEditor value={content.data ?? ""} onChange={() => {}} mode="javascript" readOnly
                readOnlyReason="Workflow scripts are executable code and are read-only in this first management surface." wrapLines={wrap} aria-label="Workflow JavaScript source" />}
      </div>
      <div className="flex h-[30px] flex-none items-center gap-2.5 border-t border-border-subtle px-4 text-xs text-text-faint">
        <span className={`h-1.5 w-1.5 rounded-full ${item.severity === "error" ? "bg-danger" : item.severity === "warning" ? "bg-warn" : "bg-ok"}`} />
        <span className="shrink-0 whitespace-nowrap">read-only · JavaScript</span>
        <span className="ml-auto min-w-0 flex-1 truncate text-right font-mono text-[11px]" title={item.surface.path}>{item.surface.path}</span>
      </div>
    </aside>
  </div>;
}

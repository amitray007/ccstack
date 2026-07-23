import {
  AlertTriangle,
  Bot,
  FileText,
  FolderOpen,
  HardDrive,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useAgentMemoryContent } from "../../hooks/useAgentMemory";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import type {
  AgentMemoryInventory,
  AgentMemoryRecord,
} from "../../lib/agent-memory-api";
import { MarkdownPreview } from "../skills/MarkdownPreview";
import { PanelSash } from "../skills/PanelSash";

export function AgentMemorySection({
  inventory,
  selectedId,
  loading = false,
  error = false,
  onSelect,
}: {
  inventory: AgentMemoryInventory | undefined;
  selectedId: string | null;
  loading?: boolean;
  error?: boolean;
  onSelect: (id: string | null) => void;
}) {
  const records = inventory?.records ?? [];
  return <section className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
    <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-3">
      <Bot size={14} className="text-text-faint" />
      <span className="text-ui font-medium text-text">Agent memory</span>
      <span className="text-xs text-text-faint">{records.length}</span>
      <span className="ml-auto text-[11px] text-text-faint">Claude-owned · display only</span>
    </div>
    {loading
      ? <div className="px-4 py-6 text-center text-xs text-text-faint">Loading agent memory…</div>
      : error
        ? <div className="px-4 py-6 text-center text-xs text-danger">Could not load agent memory.</div>
        : records.length === 0
      ? <div className="px-4 py-6 text-center text-xs text-text-faint">
        No per-agent memory has been configured or created in this scope.
      </div>
      : <>
        <div className="grid min-h-[30px] grid-cols-[28px_minmax(0,1.3fr)_90px_96px] items-center border-b border-border-subtle bg-bg-app/30 px-3 text-xs text-text-faint max-[620px]:grid-cols-[28px_minmax(0,1fr)_74px]">
          <span /><span>Agent</span><span className="max-[620px]:hidden">Scope</span><span>Memory</span>
        </div>
        {records.map((record) => <button key={record.id} type="button"
          onClick={() => onSelect(selectedId === record.id ? null : record.id)}
          className={`grid min-h-12 w-full grid-cols-[28px_minmax(0,1.3fr)_90px_96px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[620px]:grid-cols-[28px_minmax(0,1fr)_74px] ${selectedId === record.id ? "bg-bg-active" : ""}`}>
          <span className={record.status === "linked" || record.status === "empty" ? "text-text-faint" : "text-warn"}>
            {record.status === "empty" ? <FolderOpen size={14} /> : record.status === "linked" ? <Bot size={14} /> : <AlertTriangle size={14} />}
          </span>
          <span className="min-w-0 overflow-hidden pr-3">
            <span className="block truncate text-ui font-medium text-text">{record.agentName}</span>
            <span className="block truncate text-[11px] text-text-faint">{statusLabel(record)}</span>
          </span>
          <span className="text-xs capitalize text-text-faint max-[620px]:hidden">{record.scope}</span>
          <span className="text-[11px] tabular-nums text-text-faint">
            {record.files.length ? `${record.files.length} ${record.files.length === 1 ? "file" : "files"}` : "Not created"}
          </span>
        </button>)}
      </>}
  </section>;
}

export function AgentMemoryPanel({
  record,
  onClose,
}: {
  record: AgentMemoryRecord;
  onClose: () => void;
}) {
  const [selectedFileId, setSelectedFileId] = useState<string | null>(record.files[0]?.id ?? null);
  useEffect(() => setSelectedFileId(record.files[0]?.id ?? null), [record.id, record.files]);
  const selectedFile = record.files.find((file) => file.id === selectedFileId) ?? null;
  const content = useAgentMemoryContent(selectedFileId);
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle pl-4 pr-3">
        <Bot size={14} className="text-text-faint" />
        <span className="min-w-0 flex-1 truncate font-medium text-text">{record.agentName}</span>
        <span className="rounded-control border border-border px-2 py-0.5 text-[10px] capitalize text-text-faint">{record.scope}</span>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]">
          <X size={14} />
        </button>
      </div>
      <div className="border-b border-border-subtle bg-bg-raised px-4 py-3">
        <div className="break-all font-mono text-[11px] leading-5 text-text-faint">{record.path}</div>
        <div className="mt-1.5 text-[11px] text-text-muted">{statusLabel(record)}</div>
      </div>
      {record.diagnostics.length ? <div className="space-y-1.5 border-b border-border-subtle px-4 py-3">
        {record.diagnostics.map((diagnostic) => <div key={diagnostic} className="flex items-start gap-2 text-[11px] leading-5 text-warn">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />{diagnostic}
        </div>)}
      </div> : null}
      {record.files.length > 1 ? <div className="flex gap-1.5 overflow-x-auto border-b border-border-subtle px-3 py-2">
        {record.files.map((file) => <button key={file.id} type="button" onClick={() => setSelectedFileId(file.id)}
          className={`touch-control flex h-7 shrink-0 items-center gap-1.5 rounded-control border px-2.5 text-[11px] ${selectedFileId === file.id ? "border-border-strong bg-bg-active text-text" : "border-border text-text-muted hover:bg-bg-hover"}`}>
          <FileText size={12} />{file.relativePath}
        </button>)}
      </div> : null}
      <div className="min-h-0 flex-1 overflow-hidden">
        {!selectedFile
          ? <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-text-faint">
            <HardDrive size={18} />Claude has not written memory for this agent yet.
          </div>
          : content.isLoading
            ? <div className="p-6 text-xs text-text-faint">Loading agent memory…</div>
            : content.isError
              ? <div className="p-6 text-xs text-danger">Could not load this agent-memory file.</div>
              : selectedFile.markdown
                ? <div className="h-full overflow-y-auto"><MarkdownPreview content={content.data?.content ?? ""} documentName={selectedFile.name} inert /></div>
                : <pre className="h-full overflow-auto whitespace-pre-wrap p-4 font-mono text-xs leading-5 text-text-muted">{content.data?.content ?? ""}</pre>}
      </div>
      <div className="flex min-h-12 flex-none items-center justify-between gap-3 border-t border-border-subtle px-4 text-[11px] text-text-faint">
        <span>Claude-owned runtime state · no ccstack write API</span>
        {selectedFile ? <span className="shrink-0 tabular-nums">{formatBytes(selectedFile.bytes)}</span> : null}
      </div>
      {content.data?.truncated ? <div className="border-t border-warn/30 bg-warn/5 px-4 py-2 text-[11px] text-warn">
        Preview stopped at {formatBytes(content.data.previewLimitBytes)}; the file itself was not changed.
      </div> : null}
    </aside>
  </div>;
}

function statusLabel(record: AgentMemoryRecord) {
  if (record.status === "empty") return "Configured; no memory written yet";
  if (record.status === "orphan") return "Orphaned memory; agent definition missing";
  if (record.status === "ambiguous") return "Multiple agent definitions share this memory";
  if (record.status === "scope-mismatch") return "Agent exists, but uses a different memory scope";
  return `${record.files.length} ${record.files.length === 1 ? "file" : "files"} · ${formatBytes(record.totalBytes)}`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

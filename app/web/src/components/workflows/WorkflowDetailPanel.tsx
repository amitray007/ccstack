import { useEffect, useRef, useState } from "react";
import { WrapText, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import type { WorkflowListItem } from "../../lib/workflows-api";
import { useWorkflowContent } from "../../hooks/useWorkflowContent";
import { useCapabilityEditor, type EditorStatus } from "../../hooks/useSkillEditor";
import { useDeleteWorkflow } from "../../hooks/useWorkflowCrud";
import { usePanelWidth, shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";
import { CascadeConfirmModal, type CascadeConfirmData } from "../skills/CascadeConfirmModal";
import { CodeEditor } from "../skills/CodeEditor";
import { OverflowMenu, type OverflowMenuItem } from "../skills/OverflowMenu";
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

function readOnlyReason(item: WorkflowListItem): string | undefined {
  if (item.isPluginWorkflow) return "Plugin workflows live in the marketplace cache and are owned by the marketplace.";
  if (item.surface.isSymlink) return "Symlinked workflow files are read-only here to avoid writing outside the selected scope.";
  if (item.status === "nested") return "Nested workflow files are shown for diagnosis but Claude does not load them.";
  if (item.status === "near-miss") return "Only direct .js files in the workflows directory can be edited here.";
  return undefined;
}

function statusLineText(status: EditorStatus, changedLineCount: number, errorMessage: string | null): string {
  switch (status) {
    case "clean": return "saved";
    case "dirty-pending": return "checking…";
    case "dirty-diffed": return `${changedLineCount} line${changedLineCount === 1 ? "" : "s"} changed`;
    case "dirty-noop": return "saved";
    case "saving": return "saving…";
    case "error": return errorMessage ?? "error";
  }
}

export function WorkflowDetailPanel({
  item,
  onClose,
  onDirtyChange,
}: {
  item: WorkflowListItem;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const panel = usePanelWidth();
  const queryClient = useQueryClient();
  const content = useWorkflowContent(item.surface.path);
  const editor = useCapabilityEditor("workflow", item.surface.path, content.data);
  const previousStatus = useRef<EditorStatus>("clean");
  const deleteWorkflow = useDeleteWorkflow();
  const [wrap, setWrap] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<CascadeConfirmData | null>(null);
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const reason = readOnlyReason(item);
  const editable = reason === undefined;
  const deletable = !item.isPluginWorkflow && !item.surface.isSymlink;

  useEffect(() => {
    onDirtyChange(editor.isDirty);
    return () => onDirtyChange(false);
    // The editor hook is stable for a given file; only its dirty flag should notify the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.isDirty]);

  useEffect(() => {
    if (previousStatus.current === "saving" && editor.status === "clean") {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["workflows"] }),
        queryClient.invalidateQueries({ queryKey: ["workflow-content"] }),
      ]);
    }
    previousStatus.current = editor.status;
  }, [editor.status, item.surface.path, queryClient]);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!editor.isDirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editor.isDirty]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const active = document.activeElement;
      const inside = active instanceof Element && active.closest(`[data-workflow-editor="${item.surface.path}"]`);
      if (!inside || !editable) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void editor.save();
        return;
      }
      if (event.key === "Escape" && editor.isDirty) {
        event.preventDefault();
        event.stopPropagation();
        editor.revert();
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [editable, editor, item.surface.path]);

  const menuItems: OverflowMenuItem[] = [
    { key: "copy-path", label: "Copy path", onSelect: () => void navigator.clipboard?.writeText(item.surface.path) },
    ...(deletable ? [{
      key: "delete",
      label: "Delete",
      destructive: true,
      onSelect: () => {
        void deleteWorkflow.preview(item.surface.path).then((diff) => {
          setDeleteConfirm({
            kind: "workflow-delete",
            itemName: `/${item.invocationName}`,
            filePaths: diff.files.map((file) => file.path),
            onConfirm: async () => {
              await deleteWorkflow.apply(item.surface.path, diff);
              onClose();
            },
          });
        });
      },
    }] : []),
  ];
  const statusText = statusLineText(editor.status, editor.changedLineCount, editor.errorMessage);

  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle"
      data-hairline-left data-workflow-editor={item.surface.path} aria-label={`${item.invocationName} workflow source`}>
      <div className="flex min-h-11 flex-none items-center gap-2 border-b border-border-subtle py-0 pl-4 pr-3">
        <span className="flex h-4 w-4 flex-none items-center justify-center rounded bg-bg-active font-mono text-[8px] text-text-muted">wf</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={item.surface.path}>
          <span className="text-text-faint">{sourceLabel(item)}/</span><span className="text-text">{item.fileName}</span>
        </span>
        <button type="button" aria-pressed={wrap} aria-label={wrap ? "Disable text wrapping" : "Wrap long lines"}
          title={wrap ? "Disable text wrapping" : "Wrap long lines"} onClick={() => setWrap((value) => !value)}
          className="touch-icon-target group flex h-7 w-7 flex-none items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className={`flex h-7 w-7 items-center justify-center rounded-control group-focus-visible:ring-2 group-focus-visible:ring-focus ${wrap ? "bg-bg-active text-text" : "text-text-faint group-hover:bg-bg-hover group-hover:text-text"}`}><WrapText size={14} /></span>
        </button>
        <OverflowMenu items={menuItems} ariaLabel="Workflow actions" />
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target group flex h-6 w-6 flex-none items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-6 w-6 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><X size={14} /></span>
        </button>
      </div>
      <div className="flex-none border-b border-border-subtle bg-bg-raised px-4 py-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-ui font-medium text-text">/{item.invocationName}</div>
            <div className="mt-1 text-xs leading-4 text-text-faint">{item.meta.description ?? item.diagnostic ?? "Workflow metadata could not be read."}</div>
          </div>
          <span className={`shrink-0 rounded border px-2 py-0.5 text-[11px] ${statusTone(item)}`}>{statusLabel(item)}</span>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-text-faint">
          <span>{item.meta.phases.length} phase{item.meta.phases.length === 1 ? "" : "s"}</span>
          <span>{Math.ceil(item.sizeBytes / 1024)} KiB / 512 KiB</span>
          <span>takes effect next session</span>
          {item.nameDiffersFromFile ? <span className="text-warn">name differs from filename</span> : null}
        </div>
        {reason ? <p className="mt-2 text-[11px] leading-4 text-text-faint">{reason}</p> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-bg-app">
        {content.isLoading ? <div className="p-4 text-xs text-text-faint">Loading workflow source…</div>
          : content.isError ? <div className="p-4 text-xs text-danger">Could not load workflow source.</div>
            : <CodeEditor value={editor.content} onChange={editor.setContent} mode="javascript" readOnly={!editable}
                readOnlyReason={reason} wrapLines={wrap} autoFocus aria-label="Workflow JavaScript source" />}
      </div>
      <div className="flex h-[30px] flex-none items-center gap-2.5 border-t border-border-subtle px-4 text-xs text-text-faint">
        <span className={`h-1.5 w-1.5 flex-none rounded-full ${editor.status === "error" || item.severity === "error" ? "bg-danger" : item.severity === "warning" ? "bg-warn" : "bg-ok"}`} />
        <span className="shrink-0 whitespace-nowrap">{editable ? "JavaScript" : "read-only · JavaScript"}</span>
        <span className="min-w-0 flex-1 truncate text-right font-mono text-[11px]" title={item.surface.path}>{item.surface.path}</span>
        {editable ? <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <span title={editor.errorMessage ?? undefined}>{statusText}</span>
          {editor.status === "dirty-diffed" ? <>
            <kbd className="rounded border border-border border-b-2 px-1 font-mono text-[10px] text-text-muted">⌘S</kbd>
            <span>apply · next session</span>
          </> : null}
        </span> : null}
      </div>
    </aside>
    <CascadeConfirmModal data={deleteConfirm} onClose={() => setDeleteConfirm(null)} />
  </div>;
}

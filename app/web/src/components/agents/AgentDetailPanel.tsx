import { useState } from "react";
import type { AgentListItem } from "../../lib/agents-api";
import { useAgentContent } from "../../hooks/useAgentContent";
import { useDeleteAgent } from "../../hooks/useAgentCrud";
import { usePanelWidth, shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";
import { CascadeConfirmModal, type CascadeConfirmData } from "../skills/CascadeConfirmModal";
import { PanelSash } from "../skills/PanelSash";
import { SkillEditorPanel } from "../skills/SkillEditorPanel";
import { RenameAgentModal } from "./RenameAgentModal";

export function AgentDetailPanel({ item, onClose, onDirtyChange }: {
  item: AgentListItem;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const panel = usePanelWidth();
  const content = useAgentContent(item.surface.path);
  const deleteAgent = useDeleteAgent();
  const [deleteConfirm, setDeleteConfirm] = useState<CascadeConfirmData | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <SkillEditorPanel item={item} content={content.data} contentLoading={content.isLoading}
      contentError={content.isError} onClose={onClose} onDirtyChange={onDirtyChange}
      onRename={item.isPluginAgent || item.surface.isSymlink ? undefined : () => setRenameOpen(true)}
      onDelete={item.isPluginAgent || item.surface.isSymlink ? undefined : () => {
        void deleteAgent.preview(item.surface.path).then((diff) => {
          setDeleteConfirm({
            kind: "agent-delete",
            itemName: item.invocationName,
            filePaths: diff.files.map((file) => file.path),
            onConfirm: async () => {
              await deleteAgent.apply(item.surface.path, diff);
              onClose();
            },
          });
        });
      }} />
    <CascadeConfirmModal data={deleteConfirm} onClose={() => setDeleteConfirm(null)} />
    <RenameAgentModal open={renameOpen} surfacePath={item.surface.path}
      currentName={item.invocationName} onClose={() => setRenameOpen(false)} />
  </div>;
}

import type { AgentListItem } from "../../lib/agents-api";
import { useAgentContent } from "../../hooks/useAgentContent";
import { usePanelWidth, shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";
import { PanelSash } from "../skills/PanelSash";
import { SkillEditorPanel } from "../skills/SkillEditorPanel";

export function AgentDetailPanel({ item, onClose, onDirtyChange }: {
  item: AgentListItem;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const panel = usePanelWidth();
  const content = useAgentContent(item.surface.path);
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <SkillEditorPanel item={item} content={content.data} contentLoading={content.isLoading}
      contentError={content.isError} onClose={onClose} onDirtyChange={onDirtyChange} />
  </div>;
}

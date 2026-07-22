import type { CommandListItem } from "../../lib/commands-api";
import { useCommandContent } from "../../hooks/useCommandContent";
import { usePanelWidth, shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";
import { PanelSash } from "../skills/PanelSash";
import { SkillEditorPanel } from "../skills/SkillEditorPanel";

export function CommandDetailPanel({
  item,
  onClose,
  onDirtyChange,
}: {
  item: CommandListItem;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const panel = usePanelWidth();
  const { data: content, isLoading, isError } = useCommandContent(item.surface.path);
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);

  return (
    <div
      className={
        overlay
          ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app"
          : "col-start-3 row-span-2 row-start-1 flex min-h-0"
      }
      style={{ width: fullscreen ? "100vw" : panel.width }}
    >
      {fullscreen ? null : (
        <PanelSash
          value={panel.width}
          min={panel.MIN_WIDTH}
          max={panel.MAX_WIDTH}
          onPointerDown={panel.startDrag}
          isDragging={panel.isDragging}
          onDoubleClick={panel.resetWidth}
          onResizeBy={panel.resizeBy}
          onResizeTo={panel.setPanelWidth}
        />
      )}
      <SkillEditorPanel
        item={item}
        content={content}
        contentLoading={isLoading}
        contentError={isError}
        onClose={onClose}
        onDirtyChange={onDirtyChange}
      />
    </div>
  );
}

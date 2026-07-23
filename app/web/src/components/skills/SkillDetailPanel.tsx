import { useState } from "react";
import type { SkillListItem } from "../../lib/skills-api";
import { PanelSash } from "./PanelSash";
import { usePanelWidth } from "../../hooks/usePanelWidth";
import { useSkillContent } from "../../hooks/useSkillContent";
import { useDeleteSkill } from "../../hooks/useSkillCrud";
import { CascadeConfirmModal, type CascadeConfirmData } from "./CascadeConfirmModal";
import { RenameSkillModal } from "./RenameSkillModal";
import { SkillEditorPanel } from "./SkillEditorPanel";
import { shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";

/**
 * The resizable (320–min(1200,70vw) per D10) detail panel — now the sidebar EDITOR (W5,
 * superseding the read-only "Content peek" + stacked metadata sections this used to render).
 * design-guidelines.md's old "Detail panel pattern" (header, per-scope state, frontmatter-as-
 * form, file utilities, content peek, sticky footer) is replaced by
 * docs/render-sidebar-v3.html's chrome: "the file IS the panel"
 * (docs/research/sidebar-redesign.md). This component now only owns panel WIDTH/sash and the
 * Rename/Delete modals (still triggered from SkillEditorPanel's header ⋯ menu); the actual
 * header/fold/editor/status-line chrome lives in SkillEditorPanel.tsx.
 */
export function SkillDetailPanel({
  item,
  onClose,
  onDirtyChange,
  onOwnedCopyApplied,
}: {
  item: SkillListItem;
  onClose: () => void;
  /** Reports the editor's own dirty state up to SkillsScreen, which consults it before
   * navigating away (row switch, j/k + Enter, Esc) — the single unsaved-changes guard, rather
   * than a second one duplicated at the panel level. */
  onDirtyChange: (dirty: boolean) => void;
  onOwnedCopyApplied: (path: string) => void;
}) {
  const {
    width,
    viewportWidth,
    startDrag,
    isDragging,
    resetWidth,
    resizeBy,
    setPanelWidth,
    MIN_WIDTH,
    MAX_WIDTH,
  } = usePanelWidth();
  const { data: content, isLoading: contentLoading, isError: contentError } = useSkillContent(
    item.surface.path,
  );

  const [deleteConfirm, setDeleteConfirm] = useState<CascadeConfirmData | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);

  const deleteSkill = useDeleteSkill();
  const overlay = shouldOverlayPanel(viewportWidth, width);
  const fullscreen = shouldFullscreenPanel(viewportWidth);

  async function handleDeleteClick() {
    try {
      const diff = await deleteSkill.dryRun(item.surface.path);
      setDeleteConfirm({
        kind: "skill-delete",
        itemName: item.invocationName,
        filePaths: diff.files.map((f) => f.path),
        onConfirm: async () => {
          await deleteSkill.apply(item.surface.path, diff);
          onClose();
        },
      });
    } catch {
      // The overflow menu has no dedicated error slot (the old always-visible "File" section
      // did); a failed dry-run here just means the confirm modal never opens, which is a safe
      // failure — nothing was deleted, and the user can retry.
    }
  }

  return (
    <div
      className={
        overlay
          ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app"
          : "col-start-3 row-span-2 row-start-1 flex min-h-0"
      }
      style={{ width: fullscreen ? "100vw" : width }}
    >
      {fullscreen ? null : (
        <PanelSash
          value={width}
          min={MIN_WIDTH}
          max={MAX_WIDTH}
          onPointerDown={startDrag}
          isDragging={isDragging}
          onDoubleClick={resetWidth}
          onResizeBy={resizeBy}
          onResizeTo={setPanelWidth}
        />
      )}

      <SkillEditorPanel
        item={item}
        content={content}
        contentLoading={contentLoading}
        contentError={contentError}
        onClose={onClose}
        onDirtyChange={onDirtyChange}
        onRename={item.isPluginSkill ? undefined : () => setRenameOpen(true)}
        onDelete={item.isPluginSkill ? undefined : () => void handleDeleteClick()}
        onOwnedCopyApplied={onOwnedCopyApplied}
      />

      <CascadeConfirmModal data={deleteConfirm} onClose={() => setDeleteConfirm(null)} />
      <RenameSkillModal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        surfacePath={item.surface.path}
        currentName={item.invocationName}
      />
    </div>
  );
}

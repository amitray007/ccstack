import type { PointerEvent } from "react";

/**
 * The panel-resize sash — VS Code's pattern, cited directly in panel-and-table-patterns.md §1:
 * `workbench.sash.size` defaults to 4 (visible width) but the hit target is wider than what's
 * painted, so a mouse doesn't need pixel-perfect aim to grab it. We use an 8px invisible hit
 * zone centered on a 4px visible line — same idea, fixed values since this app has no user
 * setting for sash size (VS Code's 4–20 configurability, forced to 20 on touch, is out of
 * scope here — no touch target for a desktop config tool).
 */
export function PanelSash({
  onPointerDown,
  isDragging,
  onDoubleClick,
}: {
  onPointerDown: (e: PointerEvent) => void;
  isDragging: boolean;
  /** Double-click resets to the default width — a common sash convention (VS Code, Chrome
   * DevTools) that costs nothing to add and gives a keyboard-less way back to 400px. */
  onDoubleClick: () => void;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      className="group relative w-0 shrink-0 cursor-col-resize select-none"
    >
      {/* invisible hit zone — wider than the visible line, centered on it */}
      <div className="absolute inset-y-0 -left-1 -right-1 z-10" />
      {/* visible 4px line — only actually paints 1px by default (matching the hairline
          border elsewhere); brightens on hover/drag so the affordance is discoverable */}
      <div
        className={[
          "absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors duration-150",
          isDragging ? "bg-focus" : "bg-transparent group-hover:bg-border-strong",
        ].join(" ")}
      />
    </div>
  );
}

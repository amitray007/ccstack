export interface FloatingMenuPosition {
  left: number;
  top: number;
  placement: "above" | "below";
  maxHeight: number;
}

interface TriggerBounds {
  top: number;
  right: number;
  bottom: number;
}

interface FloatingSize {
  width: number;
  height: number;
}

interface ViewportSize {
  width: number;
  height: number;
}

/**
 * Right-align a floating menu to its trigger, preferring the space below it. When neither
 * side can fit the full menu, use the larger side and constrain the menu there rather than
 * clamping it over its own trigger.
 */
export function floatingMenuPosition(
  trigger: TriggerBounds,
  menu: FloatingSize,
  viewport: ViewportSize,
  margin = 8,
  gap = 4,
): FloatingMenuPosition {
  const maxLeft = Math.max(margin, viewport.width - menu.width - margin);
  const left = Math.min(Math.max(margin, trigger.right - menu.width), maxLeft);
  const belowTop = trigger.bottom + gap;
  const spaceBelow = Math.max(0, viewport.height - margin - belowTop);
  const spaceAbove = Math.max(0, trigger.top - gap - margin);
  const fitsBelow = menu.height <= spaceBelow;
  const fitsAbove = menu.height <= spaceAbove;
  const placement = fitsBelow || (!fitsAbove && spaceBelow >= spaceAbove) ? "below" : "above";
  const availableHeight = placement === "below" ? spaceBelow : spaceAbove;
  const maxHeight = Math.min(menu.height, availableHeight);
  const preferredTop =
    placement === "above" ? trigger.top - gap - maxHeight : belowTop;
  const maxTop = Math.max(margin, viewport.height - maxHeight - margin);
  const top = Math.min(Math.max(margin, preferredTop), maxTop);

  return { left, top, placement, maxHeight };
}

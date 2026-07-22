/**
 * Resolve the capability row that owns real DOM focus. Keyboard actions use this instead of a
 * mirrored React index so Tab, programmatic focus, restored focus, and j/k all agree.
 */
export function skillPathFromActiveElement(activeElement: Element | null): string | null {
  return activeElement?.getAttribute("data-capability-row") ?? null;
}

/**
 * Roving tabindex must always leave one visible row in the natural tab order. Preserve the
 * current target while it is visible; otherwise fall back to the first visible row.
 */
export function rovingSkillPath(
  focusedPath: string | null,
  visiblePaths: readonly string[],
): string | null {
  if (focusedPath !== null && visiblePaths.includes(focusedPath)) return focusedPath;
  return visiblePaths[0] ?? null;
}

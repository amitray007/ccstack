import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Panel width state — item 4 of the unit brief. 400px default, 320 min / 720 max (the
 * arithmetic in panel-and-table-patterns.md §1: 400px only fits 41 monospace columns, which is
 * why the FULL editor stays a separate route rather than growing the panel to fit 80 columns —
 * 720 is the frontmatter-form-plus-content-peek ceiling, not a code-editing width). Width
 * persists across reloads via localStorage, matching the `react-resizable-panels`
 * `autoSaveId` pattern the research cites as table stakes — this repo has no such dependency
 * yet, so this hook is the minimal equivalent rather than adding one for a single sash.
 */
const MIN_WIDTH = 320;
const MAX_WIDTH = 720;
const DEFAULT_WIDTH = 400;
const STORAGE_KEY = "ccstack:skills-panel-width";

function clamp(w: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w));
}

function readStored(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WIDTH;
    const n = Number(raw);
    return Number.isFinite(n) ? clamp(n) : DEFAULT_WIDTH;
  } catch {
    // localStorage can throw in privacy modes / disabled-storage environments — fall back
    // rather than crash the panel.
    return DEFAULT_WIDTH;
  }
}

export function usePanelWidth() {
  const [width, setWidth] = useState<number>(readStored);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(width));
    } catch {
      // Same tolerance as readStored — persistence is a nicety, not a requirement.
    }
  }, [width]);

  const startDrag = useCallback(
    (e: ReactPointerEvent) => {
      dragStartRef.current = { startX: e.clientX, startWidth: width };
      setIsDragging(true);
      (e.target as Element).setPointerCapture(e.pointerId);
    },
    [width],
  );

  useEffect(() => {
    if (!isDragging) return;

    // Native DOM PointerEvent here (window.addEventListener), NOT React's synthetic
    // PointerEvent used by startDrag above — the two are different types with the same name.
    function onMove(e: globalThis.PointerEvent) {
      const start = dragStartRef.current;
      if (!start) return;
      // The panel sits to the RIGHT of the sash and the sash is dragged from its left edge —
      // moving the pointer LEFT (negative dx) must WIDEN the panel, so the delta is inverted.
      const dx = e.clientX - start.startX;
      setWidth(clamp(start.startWidth - dx));
    }
    function onUp() {
      setIsDragging(false);
      dragStartRef.current = null;
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [isDragging]);

  const resetWidth = useCallback(() => setWidth(DEFAULT_WIDTH), []);

  return { width, startDrag, isDragging, resetWidth, MIN_WIDTH, MAX_WIDTH, DEFAULT_WIDTH };
}

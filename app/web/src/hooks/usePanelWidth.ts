import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Panel width state — D10 raised the ceiling from a fixed 720px to a VIEWPORT-RELATIVE
 * `min(1200, 70vw)`. D10's arithmetic: monospace column width ≈ `cols × font_px × 0.6` + ~80px
 * chrome, so 80 cols @ 13px needs 704px and 100 cols needs 860px — the old 720 cap fit exactly
 * 82 columns, one short of comfortable for the in-panel editor (D10 supersedes D9's "editor
 * stays a route"). 400px default / 320px min are unchanged.
 *
 * The max is recomputed on window resize (not just read once at mount) — a width stored from a
 * large monitor must not strand the panel off-screen (or past 70vw) on a smaller one. Width
 * persists across reloads via localStorage, matching the `react-resizable-panels` `autoSaveId`
 * pattern the research cites as table stakes — this repo has no such dependency yet, so this
 * hook is the minimal equivalent rather than adding one for a single sash.
 */
const MIN_WIDTH = 320;
const DEFAULT_WIDTH = 400;
const STORAGE_KEY = "ccstack:skills-panel-width";
export const COMPACT_SHELL_BREAKPOINT = 1100;
export const FULLSCREEN_PANEL_BREAKPOINT = 800;
export const MIN_LIST_PANE_WIDTH = 640;
export const NAV_WIDTH = 240;

/** `min(1200, 70vw)`, pure — exported so a plain unit test (no DOM) can assert D10's exact
 * arithmetic against a range of viewport widths without mounting the hook. */
export function computeMaxWidthFor(viewportWidth: number): number {
  return Math.min(1200, viewportWidth * 0.7);
}

/** `min(1200, 70vw)` — recomputed against the CURRENT viewport, never cached from mount time. */
function computeMaxWidth(): number {
  const viewportWidth = currentViewportWidth();
  return computeMaxWidthFor(viewportWidth);
}

function currentViewportWidth(): number {
  return typeof window !== "undefined" ? window.innerWidth : 1200;
}

/**
 * Split view is useful only while the list keeps a real working width. Below the compact-shell
 * breakpoint the nav is removed and the editor always overlays; above it, a widened editor
 * switches to overlay before it can crush the list into intrinsic-size overflow.
 */
export function shouldOverlayPanel(viewportWidth: number, panelWidth: number): boolean {
  if (viewportWidth < COMPACT_SHELL_BREAKPOINT) return true;
  return viewportWidth - NAV_WIDTH - panelWidth < MIN_LIST_PANE_WIDTH;
}

export function shouldFullscreenPanel(viewportWidth: number): boolean {
  return viewportWidth <= FULLSCREEN_PANEL_BREAKPOINT;
}

/** Pure clamp, exported for the same testability reason as computeMaxWidthFor. */
export function clampPanelWidth(w: number, maxWidth: number): number {
  return Math.min(maxWidth, Math.max(MIN_WIDTH, w));
}

const clamp = clampPanelWidth;

function readStored(maxWidth: number): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return clamp(DEFAULT_WIDTH, maxWidth);
    const n = Number(raw);
    return Number.isFinite(n) ? clamp(n, maxWidth) : clamp(DEFAULT_WIDTH, maxWidth);
  } catch {
    // localStorage can throw in privacy modes / disabled-storage environments — fall back
    // rather than crash the panel.
    return clamp(DEFAULT_WIDTH, maxWidth);
  }
}

export function usePanelWidth() {
  const [viewportWidth, setViewportWidth] = useState<number>(currentViewportWidth);
  const [maxWidth, setMaxWidth] = useState<number>(computeMaxWidth);
  const [width, setWidth] = useState<number>(() => readStored(computeMaxWidth()));
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

  // Recompute the clamp on window resize, and RE-CLAMP the current width against it — this is
  // what stops a width stored from a large monitor from stranding the panel off-screen (or past
  // 70vw) after the window shrinks, rather than only affecting the ceiling for the NEXT drag.
  useEffect(() => {
    function onResize() {
      const nextViewportWidth = currentViewportWidth();
      const nextMax = computeMaxWidthFor(nextViewportWidth);
      setViewportWidth(nextViewportWidth);
      setMaxWidth(nextMax);
      setWidth((w) => clamp(w, nextMax));
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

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
      setWidth(clamp(start.startWidth - dx, computeMaxWidth()));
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

  const resetWidth = useCallback(() => setWidth(clamp(DEFAULT_WIDTH, maxWidth)), [maxWidth]);
  const resizeBy = useCallback(
    (delta: number) => setWidth((currentWidth) => clamp(currentWidth + delta, maxWidth)),
    [maxWidth],
  );
  const setPanelWidth = useCallback(
    (nextWidth: number) => setWidth(clamp(nextWidth, maxWidth)),
    [maxWidth],
  );

  return {
    width,
    viewportWidth,
    startDrag,
    isDragging,
    resetWidth,
    resizeBy,
    setPanelWidth,
    MIN_WIDTH,
    MAX_WIDTH: maxWidth,
    DEFAULT_WIDTH,
  };
}

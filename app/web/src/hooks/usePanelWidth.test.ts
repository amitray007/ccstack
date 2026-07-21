import { describe, expect, test } from "bun:test";
import {
  clampPanelWidth,
  computeMaxWidthFor,
  shouldFullscreenPanel,
  shouldOverlayPanel,
} from "./usePanelWidth";

/**
 * D10 acceptance: the panel ceiling is viewport-relative `min(1200, 70vw)`, not the old fixed
 * 720px. D10's own arithmetic table (80 cols @13px = 704px, 100 cols = 860px, 120 cols = 1016px,
 * old 720 cap = 82 columns, 70% of 1680px = 1176px) is asserted directly here so a future
 * regression to a fixed cap fails a test, not just a manual check.
 */
describe("computeMaxWidthFor — min(1200, 70vw)", () => {
  test("on a 1680px viewport (D10's own example), max is 1176px — 70vw, not the 1200 cap", () => {
    expect(computeMaxWidthFor(1680)).toBe(1176);
  });

  test("on a very wide viewport, the 1200px absolute cap wins over 70vw", () => {
    expect(computeMaxWidthFor(2400)).toBe(1200); // 70vw would be 1680 — capped at 1200
  });

  test("on a narrow viewport, 70vw is well under the 720px legacy cap", () => {
    expect(computeMaxWidthFor(800)).toBe(560);
  });

  test("exceeds the OLD fixed 720px ceiling once the viewport is wide enough", () => {
    // The whole point of D10: a wide viewport must be able to exceed 720px.
    expect(computeMaxWidthFor(1400)).toBeGreaterThan(720);
  });
});

describe("clampPanelWidth", () => {
  test("clamps below the 320px minimum", () => {
    expect(clampPanelWidth(100, 1200)).toBe(320);
  });

  test("clamps above the current max", () => {
    expect(clampPanelWidth(2000, 1176)).toBe(1176);
  });

  test("passes through values inside the range", () => {
    expect(clampPanelWidth(500, 1176)).toBe(500);
  });

  test("re-clamping a large stored width against a SMALLER viewport's max — the resize/re-clamp requirement", () => {
    // A width persisted from a 1680px-viewport session (1176px) must not strand the panel when
    // the window later shrinks to 900px (max becomes 630px) — it must re-clamp DOWN, not stay
    // at 1176 (which would render past 70vw / off-screen).
    const storedFromWideMonitor = computeMaxWidthFor(1680); // 1176
    const smallViewportMax = computeMaxWidthFor(900); // 630
    expect(clampPanelWidth(storedFromWideMonitor, smallViewportMax)).toBe(smallViewportMax);
  });
});

describe("responsive panel presentation", () => {
  test("keeps the approved split view when both list and editor remain useful", () => {
    expect(shouldOverlayPanel(1680, 400)).toBe(false);
  });

  test("overlays a widened editor before it crushes the list pane", () => {
    expect(shouldOverlayPanel(1360, 560)).toBe(true);
    expect(shouldOverlayPanel(1680, 1176)).toBe(true);
  });

  test("compact shells always overlay, and very small screens use the editor full-screen", () => {
    expect(shouldOverlayPanel(1024, 400)).toBe(true);
    expect(shouldFullscreenPanel(800)).toBe(true);
    expect(shouldFullscreenPanel(801)).toBe(false);
  });

  test("the default width still clamps below its own 70vw maximum", () => {
    expect(clampPanelWidth(400, computeMaxWidthFor(500))).toBe(350);
  });
});

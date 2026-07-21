import { describe, expect, test } from "bun:test";
import { floatingMenuPosition } from "./floating-menu-position";

describe("floatingMenuPosition", () => {
  test("right-aligns below the trigger when there is room", () => {
    expect(
      floatingMenuPosition(
        { top: 40, right: 300, bottom: 64 },
        { width: 180, height: 100 },
        { width: 800, height: 600 },
      ),
    ).toEqual({ left: 120, top: 68, placement: "below", maxHeight: 100 });
  });

  test("flips above a trigger near the bottom edge", () => {
    expect(
      floatingMenuPosition(
        { top: 550, right: 780, bottom: 574 },
        { width: 180, height: 120 },
        { width: 800, height: 600 },
      ),
    ).toEqual({ left: 600, top: 426, placement: "above", maxHeight: 120 });
  });

  test("clamps oversized edge positions to viewport margins", () => {
    expect(
      floatingMenuPosition(
        { top: 2, right: 30, bottom: 26 },
        { width: 180, height: 400 },
        { width: 320, height: 300 },
      ),
    ).toEqual({ left: 8, top: 30, placement: "below", maxHeight: 262 });
  });

  test("constrains to the larger side instead of overlapping the trigger", () => {
    expect(
      floatingMenuPosition(
        { top: 94, right: 755, bottom: 118 },
        { width: 180, height: 138 },
        { width: 800, height: 240 },
      ),
    ).toEqual({ left: 575, top: 122, placement: "below", maxHeight: 110 });
  });
});

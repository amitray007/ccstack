import { describe, expect, test } from "bun:test";
import { rovingSkillPath, skillPathFromActiveElement } from "./skill-row-focus";

function skillRow(path: string): Element {
  return {
    getAttribute: (name: string) => (name === "data-capability-row" ? path : null),
  } as unknown as Element;
}

describe("skillPathFromActiveElement", () => {
  test("uses the row that actually owns DOM focus", () => {
    expect(skillPathFromActiveElement(skillRow("/skills/focused/SKILL.md"))).toBe(
      "/skills/focused/SKILL.md",
    );
  });

  test("returns null when focus is outside a skill row or on an interactive descendant", () => {
    const outside = { getAttribute: () => null } as unknown as Element;
    expect(skillPathFromActiveElement(outside)).toBeNull();
    expect(skillPathFromActiveElement(null)).toBeNull();
  });
});

describe("rovingSkillPath", () => {
  test("keeps the current row as the single natural tab stop while it remains visible", () => {
    expect(rovingSkillPath("b", ["a", "b", "c"])).toBe("b");
  });

  test("falls back to the first visible row before j/k and after filtering", () => {
    expect(rovingSkillPath(null, ["a", "b"])).toBe("a");
    expect(rovingSkillPath("filtered-out", ["a", "b"])).toBe("a");
  });

  test("returns null when no rows are visible", () => {
    expect(rovingSkillPath("stale", [])).toBeNull();
  });
});

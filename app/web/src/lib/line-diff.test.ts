import { describe, expect, test } from "bun:test";
import { buildLineDiff } from "./line-diff";

describe("buildLineDiff", () => {
  test("shows a replaced line as a removal followed by an addition", () => {
    expect(buildLineDiff("one\ntwo\nthree", "one\nchanged\nthree")).toEqual([
      { kind: "context", text: "one", oldLine: 1, newLine: 1 },
      { kind: "removed", text: "two", oldLine: 2 },
      { kind: "added", text: "changed", newLine: 2 },
      { kind: "context", text: "three", oldLine: 3, newLine: 3 },
    ]);
  });

  test("tracks inserted and deleted line numbers independently", () => {
    expect(buildLineDiff("one\nthree", "one\ntwo\nthree")).toContainEqual({
      kind: "added",
      text: "two",
      newLine: 2,
    });
    expect(buildLineDiff("one\ntwo\nthree", "one\nthree")).toContainEqual({
      kind: "removed",
      text: "two",
      oldLine: 2,
    });
  });

  test("collapses distant unchanged lines around the changed hunk", () => {
    const before = Array.from({ length: 12 }, (_, index) => `line ${index + 1}`).join("\n");
    const after = before.replace("line 7", "line seven");
    const result = buildLineDiff(before, after, 1);

    expect(result[0]).toEqual({ kind: "separator", text: "…" });
    expect(result.at(-1)).toEqual({ kind: "separator", text: "…" });
    expect(result).toContainEqual({ kind: "removed", text: "line 7", oldLine: 7 });
    expect(result).toContainEqual({ kind: "added", text: "line seven", newLine: 7 });
  });

  test("treats created and deleted files as additions and removals", () => {
    expect(buildLineDiff(undefined, "created")).toEqual([
      { kind: "added", text: "created", newLine: 1 },
    ]);
    expect(buildLineDiff("deleted", undefined)).toEqual([
      { kind: "removed", text: "deleted", oldLine: 1 },
    ]);
  });

  test("normalizes Windows line endings", () => {
    expect(buildLineDiff("one\r\ntwo\r\n", "one\r\nthree\r\n")).toEqual([
      { kind: "context", text: "one", oldLine: 1, newLine: 1 },
      { kind: "removed", text: "two", oldLine: 2 },
      { kind: "added", text: "three", newLine: 2 },
    ]);
  });
});

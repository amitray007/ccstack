import { describe, test, expect } from "bun:test";
import { analyzeFrontmatter, frontmatterLineCount } from "./skill-editor-doc";

describe("analyzeFrontmatter", () => {
  test("no frontmatter fence at all", () => {
    const result = analyzeFrontmatter("just a body\nwith no frontmatter\n");
    expect(result.hasFrontmatter).toBe(false);
    expect(result.keys).toEqual([]);
  });

  test("simple frontmatter — start/end line indices and key names", () => {
    const content = "---\nname: foo\ndescription: bar\n---\n# Body\n";
    const result = analyzeFrontmatter(content);
    expect(result.hasFrontmatter).toBe(true);
    // line 0 = "---", line 1 = "name: foo", line 2 = "description: bar", line 3 = "---"
    expect(result.startLine).toBe(1);
    expect(result.endLine).toBe(3);
    expect(result.keys).toEqual(["name", "description"]);
    expect(frontmatterLineCount(result)).toBe(4); // lines 0..3 inclusive
  });

  test("unknown/third-party keys are still captured (quirky-skill fixture shape)", () => {
    const content = [
      "---",
      "name: quirky-skill",
      "preamble-tier: 2",
      "triggers:",
      "  - quirky trigger one",
      "gbrain: dead-value",
      "tools: Read, Bash",
      "---",
      "Body.",
      "",
    ].join("\n");
    const result = analyzeFrontmatter(content);
    expect(result.hasFrontmatter).toBe(true);
    // "triggers:" is a top-level key; its nested list item must NOT appear as a separate key.
    expect(result.keys).toEqual(["name", "preamble-tier", "triggers", "gbrain", "tools"]);
  });

  test("block-scalar description (the real autoplan shape) doesn't produce spurious keys", () => {
    const content = [
      "---",
      "name: autoplan",
      "preamble-tier: 3",
      "description: |",
      "  Multi-line description text",
      "  that looks like it could contain a colon: here",
      "  and another one: there",
      "---",
      "# Autoplan",
      "",
    ].join("\n");
    const result = analyzeFrontmatter(content);
    // Indented continuation lines of the block scalar must be excluded (indent-guard).
    expect(result.keys).toEqual(["name", "preamble-tier", "description"]);
  });

  test("empty document", () => {
    const result = analyzeFrontmatter("");
    expect(result.hasFrontmatter).toBe(false);
    expect(result.totalLines).toBe(1);
  });
});

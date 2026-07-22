import { describe, expect, test } from "bun:test";
import { parseMarkdownPreviewDocument } from "./markdown-preview-doc";

describe("parseMarkdownPreviewDocument", () => {
  test("keeps a fence-less command entirely in the Markdown body", () => {
    expect(parseMarkdownPreviewDocument("# Deploy\n\nRun the release.")).toEqual({
      body: "# Deploy\n\nRun the release.",
      frontmatter: null,
    });
  });

  test("presents frontmatter as values without leaking its fences into the body", () => {
    const parsed = parseMarkdownPreviewDocument([
      "---",
      "name: deploy",
      "description: Ship the app",
      "allowed-tools:",
      "  - Bash",
      "  - Read",
      "---",
      "# Deploy",
      "",
      "Run it.",
    ].join("\n"));

    expect(parsed.body).toBe("# Deploy\n\nRun it.");
    expect(parsed.frontmatter?.entries).toEqual([
      ["name", "deploy"],
      ["description", "Ship the app"],
      ["allowed-tools", ["Bash", "Read"]],
    ]);
    expect(parsed.frontmatter?.error).toBeNull();
  });

  test("shows invalid frontmatter as an explicit readable error instead of hiding it", () => {
    const parsed = parseMarkdownPreviewDocument("---\nname: [broken\n---\n# Body");
    expect(parsed.body).toBe("# Body");
    expect(parsed.frontmatter?.entries).toEqual([]);
    expect(parsed.frontmatter?.error).toBeTruthy();
    expect(parsed.frontmatter?.raw).toBe("name: [broken");
  });
});

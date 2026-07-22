import { describe, test, expect } from "bun:test";
import {
  escapeHtml,
  tokenizeDocument,
  tokenizeFrontmatterLine,
  tokenizeJavaScriptLine,
  tokenizeMarkdownLine,
  tokensToHtml,
} from "./highlight";

describe("escapeHtml", () => {
  test("escapes all five special characters", () => {
    expect(escapeHtml(`<script>&"'</script>`)).toBe("&lt;script&gt;&amp;&quot;&#39;&lt;/script&gt;");
  });

  test("a literal <script> tag in file content never becomes real markup", () => {
    const html = tokensToHtml(tokenizeMarkdownLine("<script>alert(1)</script>"));
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("tokenizeFrontmatterLine", () => {
  test("a simple key: value line splits into key + value tokens", () => {
    const tokens = tokenizeFrontmatterLine("name: autoplan");
    expect(tokens.map((t) => t.cls)).toEqual(["k", "marker", "plain", "s"]);
    expect(tokens.map((t) => t.text).join("")).toBe("name: autoplan");
  });

  test("a list item line (- foo) tokenizes dash as structure, rest as value", () => {
    const tokens = tokenizeFrontmatterLine("  - run all reviews");
    expect(tokens[0]?.cls).toBe("marker");
    expect(tokens.map((t) => t.text).join("")).toBe("  - run all reviews");
  });

  test("a bare fence line", () => {
    expect(tokenizeFrontmatterLine("---")).toEqual([{ text: "---", cls: "marker" }]);
  });

  test("comments and typed scalar values are visually distinct", () => {
    expect(tokenizeFrontmatterLine("# setup")[0]?.cls).toBe("cm");
    expect(tokenizeFrontmatterLine("enabled: true").at(-1)?.cls).toBe("lit");
  });

  test("round-trips exactly — concatenated token text always equals the input line", () => {
    const lines = ["name: foo", "  - item", "---", "", "   indented continuation of a block scalar"];
    for (const line of lines) {
      const tokens = tokenizeFrontmatterLine(line);
      expect(tokens.map((t) => t.text).join("")).toBe(line);
    }
  });
});

describe("tokenizeMarkdownLine", () => {
  test("headings separate the structural marker from the title", () => {
    const tokens = tokenizeMarkdownLine("## The six decision principles");
    expect(tokens.map((token) => token.cls)).toEqual(["marker", "plain", "h"]);
    expect(tokens.at(-1)).toEqual({ text: "The six decision principles", cls: "h" });
  });

  test("a fenced code block marker gets the structural marker class", () => {
    expect(tokenizeMarkdownLine("```bash")).toEqual([{ text: "```bash", cls: "marker" }]);
  });

  test("a standalone HTML comment line gets the 'cm' class", () => {
    const tokens = tokenizeMarkdownLine("<!-- run with /autoplan -->");
    expect(tokens).toEqual([{ text: "<!-- run with /autoplan -->", cls: "cm" }]);
  });

  test("plain prose gets the 's' class", () => {
    expect(tokenizeMarkdownLine("Runs the full review gauntlet.")).toEqual([
      { text: "Runs the full review gauntlet.", cls: "s" },
    ]);
  });

  test("highlights list markers, task state, links, emphasis, and inline code", () => {
    const tokens = tokenizeMarkdownLine("- [x] **Read** [docs](https://example.test) with `bun test`");
    expect(tokens.map((token) => token.cls)).toEqual(["marker", "lit", "h", "s", "link", "s", "code"]);
    expect(tokens.map((token) => token.text).join("")).toBe("- [x] **Read** [docs](https://example.test) with `bun test`");
  });

  test("retains fenced-code state across document lines", () => {
    const lines = tokenizeDocument("```ts\nconst value = true\n```\nplain", "body");
    expect(lines.map((tokens) => tokens[0]?.cls)).toEqual(["marker", "code", "marker", "s"]);
  });

  test("round-trips exactly for every line class", () => {
    const lines = ["# Heading", "```", "plain text", "<!-- comment -->", ""];
    for (const line of lines) {
      const tokens = tokenizeMarkdownLine(line);
      expect(tokens.map((t) => t.text).join("")).toBe(line);
    }
  });
});

describe("tokenizeJavaScriptLine", () => {
  test("distinguishes workflow keywords, strings, and comments without changing bytes", () => {
    const line = "export const result = await agent('review') // run one agent";
    const tokens = tokenizeJavaScriptLine(line);
    expect(tokens.filter((token) => token.cls === "k").map((token) => token.text)).toEqual(["export", "const", "await"]);
    expect(tokens.find((token) => token.cls === "s")?.text).toBe("'review'");
    expect(tokens.at(-1)).toEqual({ text: "// run one agent", cls: "cm" });
    expect(tokens.map((token) => token.text).join("")).toBe(line);
  });

  test("always escapes workflow source before rendering", () => {
    const html = tokensToHtml(tokenizeJavaScriptLine("const x = '<script>'"));
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  test("highlights function calls, numeric literals, and multiline comments", () => {
    const lines = tokenizeDocument("pipeline(2)\n/* explain\nstill explaining */\nreturn true", "javascript");
    expect(lines[0]?.map((token) => token.cls)).toContain("fn");
    expect(lines[0]?.map((token) => token.cls)).toContain("lit");
    expect(lines[1]?.[0]?.cls).toBe("cm");
    expect(lines[2]?.[0]?.cls).toBe("cm");
    expect(lines[3]?.map((token) => token.cls)).toEqual(expect.arrayContaining(["k", "lit"]));
    expect(lines.map((tokens) => tokens.map((token) => token.text).join("")).join("\n"))
      .toBe("pipeline(2)\n/* explain\nstill explaining */\nreturn true");
  });

  test("retains template-string state across lines", () => {
    const lines = tokenizeDocument("const message = `first\nsecond`;\nreturn message", "javascript");
    expect(lines[0]?.at(-1)?.cls).toBe("s");
    expect(lines[1]?.[0]?.cls).toBe("s");
    expect(lines[2]?.[0]).toEqual({ text: "return", cls: "k" });
  });
});

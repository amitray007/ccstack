/**
 * Hand-rolled markdown + YAML-frontmatter highlighter — W5. No Shiki/Prism dependency: the
 * grammar this editor needs is small (headings, fences, frontmatter keys, comments, emphasis)
 * and the owner's brief is explicit that "total rendering control is the reason we chose this
 * approach". Monochrome only — weight and lightness, never a hue (design-guidelines.md) — so
 * every token maps to one of four classes: `tok-h` (headings, bold: weight only), `tok-k` (yaml
 * keys / muted structural), `tok-s` (string-ish emphasis, full text colour), `tok-cm` (comments,
 * faint). This mirrors render-sidebar-v3.html's `.h`/`.k`/`.s`/`.cm` exactly.
 *
 * Line-based, not a full AST: each line is classified independently (frontmatter lines get a
 * different pass than body lines) and inline spans are found with a handful of regexes. This is
 * deliberately not a general markdown parser — it only needs to LOOK right in a monospace
 * editor, not produce a correct HTML render.
 */

export type TokenClass = "h" | "k" | "s" | "cm" | "plain";

export interface Token {
  text: string;
  cls: TokenClass;
}

/** Escape text for safe injection into innerHTML — the editor never trusts file content as
 * markup, even though it's the user's own file (a `<script>` in a SKILL.md body must render as
 * literal text, not execute). */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

const HTML_COMMENT_RE = /<!--.*?-->/;
const HEADING_RE = /^(#{1,6})(\s+.*)?$/;
const YAML_KEY_RE = /^(\s*)([A-Za-z0-9_-]+)(\s*:)(.*)$/;
const YAML_LIST_ITEM_RE = /^(\s*-\s+)(.*)$/;
const FENCE_RE = /^\s*(```|~~~)/;

/** Tokenize ONE line of YAML frontmatter. Keys render `tok-k` (muted structural — matches the
 * render's `.k`), scalar values `tok-s` (full text colour), list-item dashes fold into `tok-k`
 * too since they're structure, not content. */
export function tokenizeFrontmatterLine(line: string): Token[] {
  const keyMatch = YAML_KEY_RE.exec(line);
  if (keyMatch) {
    const [, indent, key, colon, rest] = keyMatch;
    const tokens: Token[] = [];
    if (indent) tokens.push({ text: indent, cls: "plain" });
    tokens.push({ text: key ?? "", cls: "k" });
    tokens.push({ text: colon ?? "", cls: "k" });
    if (rest) tokens.push({ text: rest, cls: "s" });
    return tokens;
  }
  const listMatch = YAML_LIST_ITEM_RE.exec(line);
  if (listMatch) {
    const [, dash, rest] = listMatch;
    return [
      { text: dash ?? "", cls: "k" },
      { text: rest ?? "", cls: "s" },
    ];
  }
  if (line.trim() === "---") return [{ text: line, cls: "k" }];
  if (line.trim().length === 0) return [{ text: line, cls: "plain" }];
  // Continuation line of a block scalar (`description: |` followed by indented prose) — treat
  // as a string value, matching the previous key's colour.
  return [{ text: line, cls: "s" }];
}

/** Tokenize ONE line of the markdown body. Headings are bold+full-colour (`tok-h`), HTML
 * comments faint (`tok-cm`), fence markers muted structural (`tok-k`), everything else plain
 * body text (`tok-s`, matching the render's default `.c` text colour via the base style rather
 * than a span — but we still emit `s` for consistency/testability). */
export function tokenizeMarkdownLine(line: string): Token[] {
  if (HEADING_RE.test(line)) {
    return [{ text: line, cls: "h" }];
  }
  if (FENCE_RE.test(line)) {
    return [{ text: line, cls: "k" }];
  }
  const commentMatch = HTML_COMMENT_RE.exec(line);
  if (commentMatch && commentMatch[0] === line.trim() && commentMatch.index !== undefined) {
    const before = line.slice(0, commentMatch.index);
    const after = line.slice(commentMatch.index + commentMatch[0].length);
    const tokens: Token[] = [];
    if (before) tokens.push({ text: before, cls: "s" });
    tokens.push({ text: commentMatch[0], cls: "cm" });
    if (after) tokens.push({ text: after, cls: "s" });
    return tokens;
  }
  if (line.trim().length === 0) return [{ text: line, cls: "plain" }];
  return [{ text: line, cls: "s" }];
}

const JAVASCRIPT_TOKEN_RE = /(\/\/.*$|\/\*.*?\*\/|`(?:\\.|[^`])*`|'(?:\\.|[^'])*'|"(?:\\.|[^"])*"|\b(?:export|const|let|var|return|await|async|function|if|else|for|of|in|try|catch|throw|new|typeof|undefined|true|false|null)\b)/g;

/** Lightweight, inert JavaScript highlighting for workflow source. The parser lives server-side;
 * this pass is presentation-only and always escapes tokens before rendering. */
export function tokenizeJavaScriptLine(line: string): Token[] {
  const tokens: Token[] = [];
  let cursor = 0;
  for (const match of line.matchAll(JAVASCRIPT_TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > cursor) tokens.push({ text: line.slice(cursor, index), cls: "plain" });
    const text = match[0];
    const cls: TokenClass = text.startsWith("//") || text.startsWith("/*")
      ? "cm"
      : text.startsWith("'") || text.startsWith('"') || text.startsWith("`") ? "s" : "k";
    tokens.push({ text, cls });
    cursor = index + text.length;
  }
  if (cursor < line.length) tokens.push({ text: line.slice(cursor), cls: "plain" });
  return tokens.length > 0 ? tokens : [{ text: line, cls: "plain" }];
}

export function tokensToHtml(tokens: Token[]): string {
  return tokens
    .map((t) => {
      const escaped = escapeHtml(t.text);
      if (t.cls === "plain") return escaped;
      return `<span class="tok-${t.cls}">${escaped}</span>`;
    })
    .join("");
}

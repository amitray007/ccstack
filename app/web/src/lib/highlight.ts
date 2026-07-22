/**
 * Small, inert syntax highlighter for the textarea-backed editor.
 *
 * This is deliberately a presentation lexer, not a parser. It never executes file content and
 * every token is escaped before it reaches innerHTML. Document-level entry points preserve the
 * two states that matter across lines: Markdown fences and JavaScript block comments/templates.
 */

export type TokenClass =
  | "h"
  | "k"
  | "s"
  | "cm"
  | "marker"
  | "code"
  | "link"
  | "em"
  | "lit"
  | "fn"
  | "plain";

export interface Token {
  text: string;
  cls: TokenClass;
}

export type HighlightMode = "frontmatter" | "body" | "javascript";

/** File content is untrusted markup even when it came from the local machine. */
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

const YAML_KEY_RE = /^(\s*)([A-Za-z0-9_-]+)(\s*:)(.*)$/;
const YAML_LIST_ITEM_RE = /^(\s*-\s+)(.*)$/;

function tokenizeYamlScalar(value: string): Token[] {
  const leading = value.match(/^\s*/)?.[0] ?? "";
  const scalar = value.slice(leading.length);
  const tokens: Token[] = leading ? [{ text: leading, cls: "plain" }] : [];
  if (!scalar) return tokens;
  if (/^(?:true|false|null|~|[-+]?\d+(?:\.\d+)?)\s*(?:#.*)?$/i.test(scalar)) {
    tokens.push({ text: scalar, cls: "lit" });
  } else if (scalar.startsWith("#")) {
    tokens.push({ text: scalar, cls: "cm" });
  } else {
    tokens.push({ text: scalar, cls: "s" });
  }
  return tokens;
}

/** Tokenize one YAML-frontmatter line. */
export function tokenizeFrontmatterLine(line: string): Token[] {
  if (line.trim() === "---" || line.trim() === "...") {
    return [{ text: line, cls: "marker" }];
  }
  if (line.trimStart().startsWith("#")) return [{ text: line, cls: "cm" }];

  const keyMatch = YAML_KEY_RE.exec(line);
  if (keyMatch) {
    const [, indent = "", key = "", colon = "", rest = ""] = keyMatch;
    return [
      ...(indent ? [{ text: indent, cls: "plain" } as Token] : []),
      { text: key, cls: "k" },
      { text: colon, cls: "marker" },
      ...tokenizeYamlScalar(rest),
    ];
  }

  const listMatch = YAML_LIST_ITEM_RE.exec(line);
  if (listMatch) {
    const [, dash = "", rest = ""] = listMatch;
    return [{ text: dash, cls: "marker" }, ...tokenizeYamlScalar(rest)];
  }
  if (line.length === 0) return [{ text: line, cls: "plain" }];
  return tokenizeYamlScalar(line);
}

const MARKDOWN_INLINE_RE = /(<!--.*?-->|`[^`]*`|!\[[^\]]*\]\([^)]*\)|\[[^\]]+\]\([^)]*\)|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*]+\*|_[^_]+_)/g;

function markdownInlineClass(text: string): TokenClass {
  if (text.startsWith("<!--")) return "cm";
  if (text.startsWith("`")) return "code";
  if (text.startsWith("[") || text.startsWith("![")) return "link";
  if (text.startsWith("**") || text.startsWith("__") || text.startsWith("~~")) return "h";
  return "em";
}

function tokenizeMarkdownInline(line: string): Token[] {
  const tokens: Token[] = [];
  let cursor = 0;
  for (const match of line.matchAll(MARKDOWN_INLINE_RE)) {
    const index = match.index ?? 0;
    if (index > cursor) tokens.push({ text: line.slice(cursor, index), cls: "s" });
    tokens.push({ text: match[0], cls: markdownInlineClass(match[0]) });
    cursor = index + match[0].length;
  }
  if (cursor < line.length) tokens.push({ text: line.slice(cursor), cls: "s" });
  return tokens.length > 0 ? tokens : [{ text: line, cls: line.length ? "s" : "plain" }];
}

/** Tokenize one Markdown line outside a fenced code block. */
export function tokenizeMarkdownLine(line: string): Token[] {
  const heading = /^(\s*)(#{1,6})(\s+)(.*)$/.exec(line);
  if (heading) {
    const [, indent = "", hashes = "", spacing = "", content = ""] = heading;
    return [
      ...(indent ? [{ text: indent, cls: "plain" } as Token] : []),
      { text: hashes, cls: "marker" },
      { text: spacing, cls: "plain" },
      { text: content, cls: "h" },
    ];
  }

  if (/^\s*(```|~~~)/.test(line)) return [{ text: line, cls: "marker" }];
  if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return [{ text: line, cls: "marker" }];

  const prefix = /^(\s*)(?:(>\s*)|((?:[-+*]|\d+[.)])\s+))(\[[ xX]\]\s+)?(.*)$/.exec(line);
  if (prefix) {
    const [, indent = "", quote = "", list = "", task = "", rest = ""] = prefix;
    return [
      ...(indent ? [{ text: indent, cls: "plain" } as Token] : []),
      { text: quote || list, cls: "marker" },
      ...(task ? [{ text: task, cls: "lit" } as Token] : []),
      ...tokenizeMarkdownInline(rest),
    ];
  }

  if (/^(?: {4}|\t)/.test(line)) return [{ text: line, cls: "code" }];
  return tokenizeMarkdownInline(line);
}

const JS_KEYWORDS = new Set([
  "as", "async", "await", "break", "case", "catch", "class", "const", "continue",
  "debugger", "default", "delete", "do", "else", "export", "extends", "finally", "for",
  "from", "function", "get", "if", "import", "in", "instanceof", "let", "new", "of",
  "return", "set", "static", "super", "switch", "throw", "try", "typeof", "var", "void",
  "while", "with", "yield",
]);
const JS_LITERALS = new Set(["false", "null", "true", "undefined", "NaN", "Infinity"]);

interface JavaScriptState {
  blockComment: boolean;
  template: boolean;
}

function readQuoted(line: string, start: number, quote: "'" | '"'): number {
  let cursor = start + 1;
  while (cursor < line.length) {
    if (line[cursor] === "\\") cursor += 2;
    else if (line[cursor] === quote) return cursor + 1;
    else cursor += 1;
  }
  return line.length;
}

function readTemplate(line: string, start: number): { end: number; closed: boolean } {
  let cursor = start;
  while (cursor < line.length) {
    if (line[cursor] === "\\") cursor += 2;
    else if (line[cursor] === "`") return { end: cursor + 1, closed: true };
    else cursor += 1;
  }
  return { end: line.length, closed: false };
}

function tokenizeJavaScriptWithState(line: string, state: JavaScriptState): Token[] {
  const tokens: Token[] = [];
  let cursor = 0;
  while (cursor < line.length) {
    if (state.blockComment) {
      const end = line.indexOf("*/", cursor);
      if (end === -1) {
        tokens.push({ text: line.slice(cursor), cls: "cm" });
        cursor = line.length;
      } else {
        tokens.push({ text: line.slice(cursor, end + 2), cls: "cm" });
        cursor = end + 2;
        state.blockComment = false;
      }
      continue;
    }

    if (state.template) {
      const template = readTemplate(line, cursor);
      tokens.push({ text: line.slice(cursor, template.end), cls: "s" });
      cursor = template.end;
      state.template = !template.closed;
      continue;
    }

    if (line.startsWith("//", cursor)) {
      tokens.push({ text: line.slice(cursor), cls: "cm" });
      break;
    }
    if (line.startsWith("/*", cursor)) {
      const end = line.indexOf("*/", cursor + 2);
      if (end === -1) {
        tokens.push({ text: line.slice(cursor), cls: "cm" });
        state.blockComment = true;
        break;
      }
      tokens.push({ text: line.slice(cursor, end + 2), cls: "cm" });
      cursor = end + 2;
      continue;
    }

    const char = line[cursor];
    if (char === "'" || char === '"') {
      const end = readQuoted(line, cursor, char);
      tokens.push({ text: line.slice(cursor, end), cls: "s" });
      cursor = end;
      continue;
    }
    if (char === "`") {
      const template = readTemplate(line, cursor + 1);
      tokens.push({ text: line.slice(cursor, template.end), cls: "s" });
      cursor = template.end;
      state.template = !template.closed;
      continue;
    }

    const number = /^(?:0[xob][\da-f]+|\d+(?:\.\d+)?(?:e[-+]?\d+)?)/i.exec(line.slice(cursor));
    if (number) {
      tokens.push({ text: number[0], cls: "lit" });
      cursor += number[0].length;
      continue;
    }

    const identifier = /^[A-Za-z_$][\w$]*/.exec(line.slice(cursor));
    if (identifier) {
      const text = identifier[0];
      const after = line.slice(cursor + text.length).match(/^\s*/)?.[0].length ?? 0;
      const next = line[cursor + text.length + after];
      const cls: TokenClass = JS_KEYWORDS.has(text)
        ? "k"
        : JS_LITERALS.has(text) ? "lit" : next === "(" ? "fn" : "plain";
      tokens.push({ text, cls });
      cursor += text.length;
      continue;
    }

    const plainStart = cursor;
    cursor += 1;
    while (cursor < line.length && !/[A-Za-z_$'"`\d/]/.test(line[cursor] ?? "")) cursor += 1;
    tokens.push({ text: line.slice(plainStart, cursor), cls: "plain" });
  }
  return tokens.length > 0 ? tokens : [{ text: line, cls: "plain" }];
}

/** Tokenize one independent JavaScript line (use tokenizeDocument for cross-line state). */
export function tokenizeJavaScriptLine(line: string): Token[] {
  return tokenizeJavaScriptWithState(line, { blockComment: false, template: false });
}

/** Tokenize an entire editor block while retaining the small amount of cross-line state. */
export function tokenizeDocument(value: string, mode: HighlightMode): Token[][] {
  const lines = value.split("\n");
  if (mode === "frontmatter") return lines.map(tokenizeFrontmatterLine);

  if (mode === "body") {
    let fence: "```" | "~~~" | null = null;
    return lines.map((line) => {
      const marker = /^\s*(```|~~~)/.exec(line)?.[1] as "```" | "~~~" | undefined;
      if (marker) {
        if (fence === null) fence = marker;
        else if (fence === marker) fence = null;
        return [{ text: line, cls: "marker" }];
      }
      return fence ? [{ text: line, cls: "code" }] : tokenizeMarkdownLine(line);
    });
  }

  const state: JavaScriptState = { blockComment: false, template: false };
  return lines.map((line) => tokenizeJavaScriptWithState(line, state));
}

export function tokensToHtml(tokens: Token[]): string {
  return tokens
    .map((token) => {
      const escaped = escapeHtml(token.text);
      return token.cls === "plain" ? escaped : `<span class="tok-${token.cls}">${escaped}</span>`;
    })
    .join("");
}

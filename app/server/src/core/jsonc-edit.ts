import { modify, applyEdits, parse, type ParseError, type FormattingOptions } from "jsonc-parser";

/**
 * Minimal-mutation JSON editing — the primitive W1's dry-run/apply engine builds on for every
 * settings-file write (W2's skillOverrides today; W4's broader settings/hooks/MCP edits later).
 *
 * Why not the `yaml` package's Document API (already used for frontmatter, frontmatter.ts)?
 * Verified empirically (see scratchpad probe during this unit's build): `yaml`'s stringifier
 * does not reproduce exact source formatting once a Document has been mutated — it collapses
 * multi-line objects to one line, drops quotes from otherwise-quoted keys/values, and
 * re-flows arrays. That is exactly the "reformat is a noisy git diff" failure settings.md §8.2
 * forbids. `jsonc-parser` (the library VS Code itself uses to edit settings.json) instead does
 * SURGICAL text-splice edits via `modify()` + `applyEdits()`: only the byte range touched by a
 * change is rewritten, and every untouched key, its formatting, and its position survive
 * byte-for-byte. That is the forward-compat guarantee this whole unit exists to provide.
 *
 * Real settings.json files are strict JSON (settings.md §8.1 — verified against 13 real files,
 * 0 parse failures; comments/trailing commas are never sanctioned). `jsonc-parser`'s tolerant
 * parser is still used defensively: if a file DOES contain comments or a trailing comma (hand-
 * edited, or written by some other tool), we must not crash or corrupt it, only preserve it —
 * this module never rejects a file for having them.
 */

export interface DetectedFormatting {
  /** "\n" or "\r\n", detected from the first line ending found; defaults to "\n" for files with
   * no line breaks at all (e.g. "{}"). */
  eol: "\n" | "\r\n";
  /** Indent unit — spaces (with a specific width) or a literal tab. Defaults to 2-space, the
   * convention observed in every real settings.json file (settings.md §8.2 item 4). */
  insertSpaces: boolean;
  tabSize: number;
  /** Whether the source ends with a trailing newline — preserved on write either way
   * (settings.md's .caudex-backup finding: "No trailing newline at EOF" is a real, valid state
   * that must survive, not get silently added). */
  hasTrailingNewline: boolean;
}

/** Inspect a JSON file's own formatting so writes match it, rather than imposing a house style
 * (settings.md §8.2 item 4: "match the file's existing indent width"). Cheap heuristic, not a
 * full lexer — good enough because we only need it to drive jsonc-parser's own formatter, which
 * itself only touches the edited region. */
export function detectFormatting(src: string): DetectedFormatting {
  const crlfMatch = /\r\n/.test(src);
  const eol: "\n" | "\r\n" = crlfMatch ? "\r\n" : "\n";

  // First indented line after an opening brace/bracket gives us the indent unit.
  const indentMatch = /\r?\n([ \t]+)\S/.exec(src);
  let insertSpaces = true;
  let tabSize = 2;
  if (indentMatch?.[1]) {
    const indent = indentMatch[1];
    if (indent.startsWith("\t")) {
      insertSpaces = false;
      tabSize = 1;
    } else {
      insertSpaces = true;
      tabSize = indent.length;
    }
  }

  const hasTrailingNewline = src.length > 0 && (src.endsWith("\n") || src.endsWith("\r\n"));

  return { eol, insertSpaces, tabSize, hasTrailingNewline };
}

function toFormattingOptions(f: DetectedFormatting): FormattingOptions {
  return { eol: f.eol, insertSpaces: f.insertSpaces, tabSize: f.tabSize };
}

/** Ensure the trailing-newline presence of `out` matches what the source had — jsonc-parser's
 * `applyEdits` does not touch EOF newline state on its own for edits that don't reach the end
 * of the file, but a create-from-empty or a final-key edit near EOF can change it, so this is
 * an explicit, tested guarantee rather than an assumption. */
function matchTrailingNewline(out: string, formatting: DetectedFormatting): string {
  const has = out.endsWith("\n") || out.endsWith("\r\n");
  if (has === formatting.hasTrailingNewline) return out;
  if (formatting.hasTrailingNewline) {
    return out + formatting.eol;
  }
  return out.replace(/\r?\n$/, "");
}

/**
 * Set a value at `path` inside a JSON document's text, preserving every other key's formatting.
 * `sourceText` may be "" (file does not exist yet) — jsonc-parser synthesizes a minimal valid
 * document in that case (create-if-missing, W2's requirement).
 */
export function setJSONPath(
  sourceText: string,
  path: (string | number)[],
  value: unknown,
): string {
  const formatting = detectFormatting(sourceText);
  const edits = modify(sourceText, path, value, editOptionsFor(sourceText, formatting));
  const out = applyEdits(sourceText, prettifyEdits(edits, sourceText, formatting, path));
  return matchTrailingNewline(out, formatting);
}

/**
 * Re-format each spliced edit in place. A pure insert (`length === 0`) into an existing document
 * is the case that needs it — jsonc-parser emits `,"key": {"a":"b"}` with no line breaks once we
 * stop passing `formattingOptions`. Replacements of an existing value are left alone: their
 * surrounding formatting already exists in the file and is not ours to restyle.
 */
function prettifyEdits(
  edits: ReturnType<typeof modify>,
  sourceText: string,
  formatting: DetectedFormatting,
  path: (string | number)[],
): ReturnType<typeof modify> {
  if (sourceText.trim() === "") return edits; // create path is already formatted
  const depth = Math.max(1, path.length - 1);
  return edits.map((e) => {
    if (e.length !== 0 || !e.content) return e;
    const leading = e.content.startsWith(",") ? "," : "";
    const body = leading ? e.content.slice(1) : e.content;
    const formatted = formatInsertedText(body, formatting, depth);
    return {
      ...e,
      content: `${leading}${formatting.eol}${indentUnit(formatting).repeat(depth)}${formatted.trimStart()}`,
    };
  });
}

/**
 * THE FORWARD-COMPAT GUARANTEE LIVES HERE. Passing `formattingOptions` to `modify()` makes
 * jsonc-parser re-format the WHOLE document, not just the range it splices — an untouched
 * `"permissions": { "allow": ["x"] }` comes back expanded across four lines. That is a real
 * defect (docs/bugs/w1-reformat-defect.md): these files are committed to users' repos, and a
 * reformat we did not intend is a noisy diff we cannot justify.
 *
 * Measured on the same input:
 *   with formattingOptions → one edit of length 35, rewriting the siblings
 *   without                → one edit of length 0, a pure insert
 *
 * So: splice surgically into an EXISTING document, and only ask jsonc-parser to format when
 * creating a document from scratch, where there are no siblings whose formatting could be lost.
 */
function editOptionsFor(sourceText: string, formatting: DetectedFormatting) {
  const isCreate = sourceText.trim() === "";
  return isCreate ? { formattingOptions: toFormattingOptions(formatting) } : {};
}

/** One indent level, in the file's own idiom. */
function indentUnit(f: DetectedFormatting): string {
  return f.insertSpaces ? " ".repeat(f.tabSize) : "\t";
}

/**
 * Format ONLY the text jsonc-parser spliced in.
 *
 * Dropping `formattingOptions` (above) stops the whole-document reformat, but it also means the
 * inserted text arrives unformatted: `},"skillOverrides": {"real-skill":"off"}` — correct JSON,
 * ugly diff. So we re-format just the inserted range ourselves, using the indentation detected
 * from the file. Untouched bytes are never in scope here, which is the entire point.
 *
 * `depth` is the nesting level the insert sits at (1 = a top-level key inside the root object).
 */
function formatInsertedText(text: string, formatting: DetectedFormatting, depth: number): string {
  const unit = indentUnit(formatting);
  const eol = formatting.eol;
  let out = "";
  let level = depth;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;

    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === "{" || ch === "[") {
      level++;
      out += ch + eol + unit.repeat(level);
    } else if (ch === "}" || ch === "]") {
      level--;
      out += eol + unit.repeat(level) + ch;
    } else if (ch === ",") {
      out += ch + eol + unit.repeat(level);
    } else if (ch === ":") {
      out += ": ";
      // skip a single following space so we don't double it
      if (text[i + 1] === " ") i++;
    } else if (ch === " ") {
      // drop incidental whitespace; structure above supplies it
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Delete the value at `path`. Per D1/skills.md §9.1: removing an override must delete the key
 * entirely (return to "no opinion"), never write a sentinel like `"on"` — those are different
 * states (absent vs. explicit "on"). jsonc-parser's `modify(path, undefined, ...)` is exactly
 * a delete operation, not a "set to undefined/null" no-op.
 */
export function deleteJSONPath(sourceText: string, path: (string | number)[]): string {
  const formatting = detectFormatting(sourceText);
  const edits = modify(sourceText, path, undefined, editOptionsFor(sourceText, formatting));
  const out = applyEdits(sourceText, edits);
  return matchTrailingNewline(out, formatting);
}

/** Tolerant parse — never throws, returns errors alongside the best-effort parsed value. Used
 * only for validation/inspection; never for round-tripping (that's setJSONPath/deleteJSONPath,
 * which never go through a parse->stringify cycle at all). */
export function tolerantParseJSON(sourceText: string): {
  value: unknown;
  errors: ParseError[];
} {
  const errors: ParseError[] = [];
  const value = parse(sourceText, errors, { allowTrailingComma: true, disallowComments: false });
  return { value, errors };
}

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
  const edits = modify(sourceText, path, value, {
    formattingOptions: toFormattingOptions(formatting),
  });
  const out = applyEdits(sourceText, edits);
  return matchTrailingNewline(out, formatting);
}

/**
 * Delete the value at `path`. Per D1/skills.md §9.1: removing an override must delete the key
 * entirely (return to "no opinion"), never write a sentinel like `"on"` — those are different
 * states (absent vs. explicit "on"). jsonc-parser's `modify(path, undefined, ...)` is exactly
 * a delete operation, not a "set to undefined/null" no-op.
 */
export function deleteJSONPath(sourceText: string, path: (string | number)[]): string {
  const formatting = detectFormatting(sourceText);
  const edits = modify(sourceText, path, undefined, {
    formattingOptions: toFormattingOptions(formatting),
  });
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

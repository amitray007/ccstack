import { parseDocument, Document } from "yaml";

/**
 * Frontmatter parsing — lossless by construction (F3 requirement + skills.md §7/§8, agents.md
 * §6/§7). Uses the EXACT frontmatter regexes recovered from the 2.1.215 binary (both docs
 * agree these are verbatim), and yaml's Document API (not parse/stringify) so key order,
 * comments, block-scalar style, and flow-vs-block collection style all survive a round-trip.
 */

// Verbatim from skills.md §7 / agents.md §6 — CRLF-tolerant, trailing-tab-tolerant, tolerant
// of a blank line before the closing fence (handled by [\s\S]*? being lazy + multiline).
const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/;

export interface ParsedFile {
  /** True if a frontmatter fence was found and parsed without error. */
  hasFrontmatter: boolean;
  /** The live yaml Document — mutate this, then call reserialize() to write back. */
  frontmatterDoc: Document | undefined;
  /** Raw frontmatter block text (between the fences), for diffing/debugging. */
  frontmatterRaw: string;
  /** Everything after the closing fence, byte-for-byte, including its leading newline. */
  body: string;
  /** The original line-ending style detected in the frontmatter block ("\n" or "\r\n"). */
  lineEnding: "\n" | "\r\n";
  /** True if the file had no frontmatter fence at all — body is the whole file. */
  missingFrontmatter: boolean;
  /**
   * Exact original fence text, e.g. "---\n" or "---  \r\n" — captured so reserialize() can
   * reproduce it even though the closing fence's own leading whitespace/CRLF is not part of
   * frontmatterRaw or body.
   */
  openFence: string;
  closeFence: string;
}

/**
 * Parse a SKILL.md / agent .md file's frontmatter. Never throws on malformed YAML — mirrors
 * Claude Code's own behaviour (skills.md §7: "malformed YAML => loads with empty metadata").
 * Returns hasFrontmatter: false in that case so callers can flag rather than crash.
 */
export function parseFrontmatter(raw: string): ParsedFile {
  const lineEnding: "\n" | "\r\n" = raw.includes("\r\n") ? "\r\n" : "\n";
  const match = FRONTMATTER_RE.exec(raw);

  if (!match) {
    return {
      hasFrontmatter: false,
      frontmatterDoc: undefined,
      frontmatterRaw: "",
      body: raw,
      lineEnding,
      missingFrontmatter: true,
      openFence: "",
      closeFence: "",
    };
  }

  const openFence = match[1] === undefined ? "" : raw.slice(0, raw.indexOf(match[1]));
  const frontmatterRaw = match[1] ?? "";
  const closeFenceStart = openFence.length + frontmatterRaw.length;
  const closeFence = raw.slice(closeFenceStart, match[0].length);
  const body = raw.slice(match[0].length);

  try {
    const doc = parseDocument(frontmatterRaw, { keepSourceTokens: true });
    if (doc.errors.length > 0) {
      return {
        hasFrontmatter: false,
        frontmatterDoc: undefined,
        frontmatterRaw,
        body: raw, // treat as if there was no frontmatter — show whole file as body
        lineEnding,
        missingFrontmatter: false,
        openFence: "",
        closeFence: "",
      };
    }
    return {
      hasFrontmatter: true,
      frontmatterDoc: doc,
      frontmatterRaw,
      body,
      lineEnding,
      missingFrontmatter: false,
      openFence,
      closeFence,
    };
  } catch {
    return {
      hasFrontmatter: false,
      frontmatterDoc: undefined,
      frontmatterRaw,
      body: raw,
      lineEnding,
      missingFrontmatter: false,
      openFence: "",
      closeFence: "",
    };
  }
}

/**
 * Reserialize a parsed file back to its original fence style.
 *
 * `mutated: false` (the default) reproduces the ORIGINAL bytes exactly, by construction —
 * it never round-trips through the yaml stringifier at all, because that stringifier does
 * not reproduce exact source spacing inside flow collections (`[office-hours]` -> `[
 * office-hours ]` was observed and is why this function does not trust `doc.toString()` for
 * unmodified documents). This is what makes the golden-fixture byte-identity test meaningful:
 * it is testing "we read the file back out unchanged", not "yaml's stringifier happens to
 * agree with the source".
 *
 * `mutated: true` is for the write path (a later unit, W4): once frontmatter has genuinely
 * been edited there is no original text to fall back to, so this reserializes from the
 * document tree and accepts that flow-collection spacing may normalize. Per skills.md §8.1,
 * a caller that cannot tolerate that should route to the raw editor instead.
 */
export function reserialize(
  parsed: ParsedFile,
  originalRaw: string,
  opts: { mutated?: boolean } = {},
): string {
  if (!parsed.hasFrontmatter || !parsed.frontmatterDoc) {
    return originalRaw;
  }
  if (!opts.mutated) {
    return originalRaw;
  }
  const fmText = parsed.frontmatterDoc.toString();
  return `${parsed.openFence}${fmText}${parsed.closeFence}${parsed.body}`;
}

/** Extract a plain JS object view of the frontmatter for read-only display / validation. */
export function frontmatterToJS(parsed: ParsedFile): Record<string, unknown> | undefined {
  if (!parsed.frontmatterDoc) return undefined;
  return (parsed.frontmatterDoc.toJS() ?? {}) as Record<string, unknown>;
}

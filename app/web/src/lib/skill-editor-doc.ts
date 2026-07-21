/**
 * W5 — line-model helpers for the editor. The textarea/pre pair always holds the FULL document
 * (frontmatter included) as a single string; "folding" the frontmatter is purely a rendering
 * concern — which lines the `<pre>` paints and which the fold bar summarizes — never a
 * document-mutation concern. This is what satisfies the acceptance check "collapsing hides
 * those lines from view but they remain part of the document; expanding and editing must work,
 * and the saved file must contain them": the textarea's `value` never drops the frontmatter,
 * only the rendered line range changes.
 *
 * Client-side mirror of the server's frontmatter regex (app/server/src/core/frontmatter.ts) —
 * intentionally simple (line-counting only, no YAML parsing) because the editor only needs to
 * know WHERE the fence is and WHICH key names to show in the collapsed bar, not to validate or
 * mutate the YAML tree. The server remains the single source of truth for parse correctness;
 * this is a display helper only.
 */

const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/;
const YAML_KEY_LINE_RE = /^([A-Za-z0-9_-]+)\s*:/;

export interface FrontmatterExtent {
  hasFrontmatter: boolean;
  /** 0-based index of the first line INSIDE the fence (the line after the opening `---`). */
  startLine: number;
  /** 0-based index of the closing `---` line itself. */
  endLine: number;
  /** Top-level YAML key names found in the frontmatter block, in document order. */
  keys: string[];
  /** Total line count of the whole document — callers clamp against this. */
  totalLines: number;
}

export function analyzeFrontmatter(content: string): FrontmatterExtent {
  const totalLines = content.length === 0 ? 1 : content.split("\n").length;
  const match = FRONTMATTER_RE.exec(content);
  if (!match) {
    return { hasFrontmatter: false, startLine: 0, endLine: 0, keys: [], totalLines };
  }
  // openFenceText is everything up to and including the opening fence's own newline (e.g.
  // "---\n"), so it always ends in "\n" — splitting it on "\n" therefore produces one MORE
  // element than the number of lines it spans (a trailing "" from the final split). The line
  // index of the first line AFTER the fence is exactly that split length minus 1, not the
  // split length itself.
  const openFenceText = content.slice(0, content.indexOf(match[1] ?? "", 0));
  const startLine = openFenceText.split("\n").length - 1;
  const raw = match[1] ?? "";
  const rawLineCount = raw.length === 0 ? 0 : raw.split("\n").length;
  const endLine = startLine + rawLineCount; // the closing `---` line index

  const keys: string[] = [];
  for (const line of raw.split("\n")) {
    // Only a TOP-LEVEL key (no leading whitespace) counts for the fold bar's summary — nested
    // keys under a list/map would over-fill "key names shown inline" with noise.
    if (/^\s/.test(line)) continue;
    const keyMatch = YAML_KEY_LINE_RE.exec(line);
    if (keyMatch?.[1]) keys.push(keyMatch[1]);
  }

  return { hasFrontmatter: true, startLine, endLine, keys, totalLines };
}

/** Line count of the frontmatter block INCLUDING both fences — what the fold bar's
 * "frontmatter, N lines" label reports. */
export function frontmatterLineCount(extent: FrontmatterExtent): number {
  if (!extent.hasFrontmatter) return 0;
  return extent.endLine - extent.startLine + 2; // +2 for the two `---` fence lines
}

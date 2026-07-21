/**
 * Middle-truncating label.
 *
 * WHY THIS EXISTS: 121 of our 174 skill identifiers are namespaced `plugin:skill`, so they
 * share a long, low-information prefix and differ only in the suffix. CSS `text-overflow:
 * ellipsis` truncates from the END, which collapses them to identical strings:
 *
 *   compound-engineering:ce-agent-nati…
 *   compound-engineering:ce-riffrec-fe…
 *   compound-engineering:ce-clean-gone…
 *
 * Middle truncation preserves the discriminating part:
 *
 *   compound-enginee…ive-architecture
 *   compound-enginee…eedback-analysis
 *   compound-enginee…an-gone-branches
 *
 * This is the documented pattern for strings with a shared prefix (PatternFly "Truncate"
 * design guidelines; IBM iTwinUI `MiddleTextTruncation`, which preserves a fixed number of
 * trailing chars). macOS Finder middle-truncates long filenames for the same reason.
 *
 * The full string always stays in `title` and in the accessibility tree, so truncation is a
 * visual compromise and never data loss.
 */

/** Characters of the tail to protect. iTwinUI defaults to 6; our suffixes carry the meaning
 *  (`ce-agent-native-architecture`), so we keep considerably more. */
const DEFAULT_TAIL = 16;

export function middleTruncate(value: string, max: number, tail = DEFAULT_TAIL): string {
  if (max <= 1 || value.length <= max) return value;
  // Guarantee at least one leading char, so the prefix never vanishes entirely.
  const tailLen = Math.min(tail, Math.max(1, max - 2));
  const headLen = Math.max(1, max - tailLen - 1); // -1 for the ellipsis
  return `${value.slice(0, headLen)}…${value.slice(value.length - tailLen)}`;
}

export function MiddleTruncate({
  value,
  max,
  className,
}: {
  value: string;
  /** Max rendered characters. Chosen by the column, not measured — see note below. */
  max: number;
  className?: string;
}) {
  const shown = middleTruncate(value, max);
  return (
    // title carries the full value; the visible text is the truncated form. Screen readers
    // read the element's text content, so we keep the full value available via title rather
    // than aria-label, which would override the visible text for AT users who can see it.
    <span className={className} title={shown === value ? undefined : value}>
      {shown}
    </span>
  );
}

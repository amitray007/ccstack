import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { tokenizeFrontmatterLine, tokenizeJavaScriptLine, tokenizeMarkdownLine, tokensToHtml } from "../../lib/highlight";

/**
 * The transparent-textarea-over-highlighted-pre editor — W5's core technique, per the unit
 * brief ("Textarea, NOT CodeMirror... The technique is a transparent <textarea> layered over a
 * highlighted <pre>, scroll-synced"). This is the known failure mode: alignment breaks if the
 * two layers diverge on ANYTHING that affects glyph metrics.
 *
 * Both layers share:
 *   - identical font-family / font-size / line-height / letter-spacing / tab-size
 *   - identical padding (padding-inline: 1ch, matching the render's `.ln .c`)
 *   - identical white-space / overflow-wrap rules in both layers. In wrap mode, each gutter
 *     row adopts the measured height of its highlighted logical line so continuation rows do
 *     not desync the line numbers from the textarea.
 *   - the SAME box model (border-box, no border on either layer, so neither shifts the other)
 *
 * The textarea has transparent text (`color: transparent`) but a REAL, visible caret
 * (`caret-color`, via the `caret-text` utility) — the caret is native, drawn by the browser at
 * the textarea's own glyph position, so it is exact by construction as long as the textarea's
 * own font metrics match the pre's. Selection highlight also comes from the textarea's native
 * `::selection`, left visible (not hidden) so drag-select still shows feedback; text itself is
 * invisible only in the sense of colour (transparent, not visibility:hidden, which would also
 * hide the caret).
 *
 * ONE editor instance renders ONE contiguous block of text starting at document line
 * `firstLineNumber` (so the gutter shows real document line numbers even when this instance is
 * showing the file's body, not its start — see the frontmatter fold, which mounts two of these:
 * one for the frontmatter block, one for the body, each owning its own scroll region. The fold
 * is a MOUNT/unmount decision made by the parent, never a mid-document hidden-line hack inside
 * a single textarea — a plain textarea can't give one internal line zero height without
 * desyncing from its own scrollHeight.)
 */
export interface CodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  /** 1-based document line number of this block's first line — the gutter numbers from here,
   * not from 1, so a body editor mounted after a folded frontmatter block still shows real
   * document line numbers (matching the render's gutter starting at "10", not "1"). */
  firstLineNumber?: number;
  /** Called with the 1-based DOCUMENT line number the caret currently sits on. */
  onCaretLine?: (line: number) => void;
  /** Which per-block tokenizer to use — frontmatter lines get YAML-shaped highlighting, body
   * lines get markdown-shaped highlighting. */
  mode: "frontmatter" | "body" | "javascript";
  /** 1-based DOCUMENT line number to paint as the active row (render's `.ln.cur`) — undefined
   * or out-of-range for this block simply paints no active row here. */
  activeLine?: number;
  readOnly?: boolean;
  readOnlyReason?: string;
  autoFocus?: boolean;
  /** Soft-wrap long visual lines without changing the saved document bytes. */
  wrapLines?: boolean;
  "aria-label"?: string;
}

function computeHtml(value: string, mode: "frontmatter" | "body" | "javascript"): string[] {
  const tokenize = mode === "frontmatter"
    ? tokenizeFrontmatterLine
    : mode === "javascript" ? tokenizeJavaScriptLine : tokenizeMarkdownLine;
  return value.split("\n").map((line) => tokensToHtml(tokenize(line)) || "​");
}

export function CodeEditor({
  value,
  onChange,
  firstLineNumber = 1,
  onCaretLine,
  mode,
  activeLine,
  readOnly,
  readOnlyReason,
  autoFocus,
  wrapLines = false,
  ...aria
}: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const tabEscapeArmedRef = useRef(false);
  const instructionsId = useId();
  const [wrappedLineHeights, setWrappedLineHeights] = useState<number[]>([]);

  const lineTexts = useMemo(() => value.split("\n"), [value]);
  const html = useMemo(() => computeHtml(value, mode), [value, mode]);

  const onScroll = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  }, []);

  const reportCaretLine = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta || !onCaretLine) return;
    const upToCaret = ta.value.slice(0, ta.selectionStart);
    const line = upToCaret.split("\n").length;
    onCaretLine(firstLineNumber + line - 1);
  }, [onCaretLine, firstLineNumber]);

  useEffect(() => {
    reportCaretLine();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (autoFocus) textareaRef.current?.focus();
  }, [autoFocus]);

  // The textarea wraps natively, while the highlighted layer renders one div per logical line.
  // Measure those divs so the gutter gives each logical line the same visual height. A
  // ResizeObserver keeps the measurement correct while the resizable editor panel changes
  // width. This preserves logical line numbers without inserting characters into the document.
  const measureWrappedLineHeights = useCallback(() => {
    if (!wrapLines || !preRef.current) {
      setWrappedLineHeights((current) => (current.length === 0 ? current : []));
      return;
    }
    const next = Array.from(preRef.current.children)
      .slice(0, html.length)
      .map((child) => Math.max(20, child.getBoundingClientRect().height));
    setWrappedLineHeights((current) =>
      current.length === next.length && current.every((height, index) => height === next[index])
        ? current
        : next,
    );
  }, [wrapLines, html]);

  useLayoutEffect(() => {
    measureWrappedLineHeights();
    const pre = preRef.current;
    if (!pre || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureWrappedLineHeights);
    observer.observe(pre);
    return () => observer.disconnect();
  }, [measureWrappedLineHeights]);

  useEffect(() => {
    if (!wrapLines) return;
    // A horizontal offset from no-wrap mode would make the freshly wrapped text appear shifted.
    if (textareaRef.current) textareaRef.current.scrollLeft = 0;
    if (preRef.current) preRef.current.scrollLeft = 0;
  }, [wrapLines]);

  // Editable files keep Tab indentation, with the standard "Escape, then Tab" exit path used
  // by code editors. Read-only plugin files never trap Tab. The escape key is stopped here so
  // arming focus exit does not also close the entire panel underneath the editor.
  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Escape") {
        // A read-only textarea does not consume Tab, so it needs no escape hatch. Let Escape
        // reach the screen-level handler and close the editor as users expect.
        if (readOnly) return;
        e.preventDefault();
        e.stopPropagation();
        tabEscapeArmedRef.current = true;
        return;
      }
      if (e.key === "Tab") {
        if (readOnly || tabEscapeArmedRef.current) {
          tabEscapeArmedRef.current = false;
          return;
        }
        e.preventDefault();
        const ta = e.currentTarget;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const next = value.slice(0, start) + "\t" + value.slice(end);
        onChange(next);
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + 1;
          ta.focus();
        });
        return;
      }
      tabEscapeArmedRef.current = false;
    },
    [value, onChange, readOnly],
  );

  return (
    <div className="relative flex min-h-0 w-full font-mono text-[13px] leading-[20px]">
      <span id={instructionsId} className="sr-only">
        {readOnly
          ? "Read-only document content. Tab moves to the next control."
          : "Document editor. Press Escape, then Tab to move focus out of the editor."}
      </span>
      {/* gutter — tabular-nums line numbers, real document numbers via firstLineNumber */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="pointer-events-none sticky left-0 select-none overflow-hidden whitespace-pre bg-bg-app text-right text-text-faint [font-variant-numeric:tabular-nums]"
        style={{ minWidth: "5ch" }}
      >
        {lineTexts.map((_, i) => {
          const docLine = firstLineNumber + i;
          return (
            <div
              key={i}
              className={`px-[1ch] ${docLine === activeLine ? "bg-bg-hover text-text-muted" : ""}`}
              style={wrapLines ? { height: wrappedLineHeights[i] ?? 20 } : undefined}
            >
              {docLine}
            </div>
          );
        })}
      </div>

      {/* the two perfectly-aligned layers: highlighted <pre> behind, transparent <textarea> on top */}
      <div className="relative min-h-0 flex-1">
        <pre
          ref={preRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 m-0 overflow-hidden px-[1ch] text-text-muted ${
            wrapLines ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"
          }`}
          style={{
            fontFamily: "inherit",
            fontSize: "inherit",
            lineHeight: "inherit",
            letterSpacing: "inherit",
            tabSize: 2,
          }}
        >
          {html.map((h, i) => {
            const docLine = firstLineNumber + i;
            return (
              <div
                key={i}
                className={docLine === activeLine ? "bg-bg-hover" : ""}
                dangerouslySetInnerHTML={{ __html: h }}
              />
            );
          })}
        </pre>

        <textarea
          ref={textareaRef}
          value={value}
          readOnly={readOnly}
          title={readOnly ? readOnlyReason : undefined}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => onChange(e.target.value)}
          onScroll={onScroll}
          onKeyDown={onKeyDown}
          onBlur={() => {
            tabEscapeArmedRef.current = false;
          }}
          onKeyUp={reportCaretLine}
          onClick={reportCaretLine}
          onSelect={reportCaretLine}
          aria-label={aria["aria-label"] ?? "Document content"}
          aria-describedby={instructionsId}
          className={[
            "relative h-full min-h-[inherit] w-full resize-none bg-transparent px-[1ch] text-transparent",
            wrapLines ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre",
            "caret-text outline-none",
            readOnly ? "cursor-default" : "",
          ].join(" ")}
          style={{
            fontFamily: "inherit",
            fontSize: "inherit",
            lineHeight: "inherit",
            letterSpacing: "inherit",
            tabSize: 2,
          }}
          wrap={wrapLines ? "soft" : "off"}
        />
      </div>
    </div>
  );
}

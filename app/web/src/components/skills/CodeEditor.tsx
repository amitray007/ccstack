import { useCallback, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { tokenizeFrontmatterLine, tokenizeMarkdownLine, tokensToHtml } from "../../lib/highlight";

/**
 * The transparent-textarea-over-highlighted-pre editor — W5's core technique, per the unit
 * brief ("Textarea, NOT CodeMirror... The technique is a transparent <textarea> layered over a
 * highlighted <pre>, scroll-synced"). This is the known failure mode: alignment breaks if the
 * two layers diverge on ANYTHING that affects glyph metrics.
 *
 * Both layers share:
 *   - identical font-family / font-size / line-height / letter-spacing / tab-size
 *   - identical padding (padding-inline: 1ch, matching the render's `.ln .c`)
 *   - white-space: pre (never pre-wrap — a wrapped visual line would desync the textarea's
 *     logical line from the pre's rendered line, which is exactly the wrap-related failure
 *     the "long lines" acceptance check is testing for)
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
  mode: "frontmatter" | "body";
  /** 1-based DOCUMENT line number to paint as the active row (render's `.ln.cur`) — undefined
   * or out-of-range for this block simply paints no active row here. */
  activeLine?: number;
  readOnly?: boolean;
  readOnlyReason?: string;
  autoFocus?: boolean;
  "aria-label"?: string;
}

function computeHtml(value: string, mode: "frontmatter" | "body"): string[] {
  const tokenize = mode === "frontmatter" ? tokenizeFrontmatterLine : tokenizeMarkdownLine;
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
  ...aria
}: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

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

  // Tab inserts a literal tab character rather than moving focus — a markdown/YAML editor is
  // useless if Tab can't be typed. The unit brief explicitly calls out tabs as an alignment
  // test case, so this is not optional polish.
  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Tab") {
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
      }
    },
    [value, onChange],
  );

  return (
    <div className="relative flex min-h-0 w-full font-mono text-[13px] leading-[20px]">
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
            <div key={i} className={`px-[1ch] ${docLine === activeLine ? "bg-bg-hover text-text-muted" : ""}`}>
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
          className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre px-[1ch] text-text-muted"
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
          onKeyUp={reportCaretLine}
          onClick={reportCaretLine}
          onSelect={reportCaretLine}
          aria-label={aria["aria-label"] ?? "Skill file content"}
          className={[
            "relative h-full min-h-[inherit] w-full resize-none whitespace-pre bg-transparent px-[1ch] text-transparent",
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
          wrap="off"
        />
      </div>
    </div>
  );
}

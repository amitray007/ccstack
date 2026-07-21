import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A minimal click-to-open popover — D8's split ("hand-roll where the design demands it", but
 * "reach for the library when the hard part is behaviour"). This one is deliberately tiny
 * (no focus trap, no positioning engine) because its two call sites (status-line scope dot,
 * status-line path) are both low-stakes, dismiss-on-outside-click info surfaces, not forms —
 * the accessibility-hard cases D8 reserves for a real library (Dialog, combobox) don't apply
 * here. docs/research/sidebar-redesign.md: "Where popovers finally earn their place" — the
 * precedence chain and file metadata, both tertiary detail that doesn't earn permanent space.
 */
export function Popover({
  trigger,
  children,
  ariaLabel,
  fill,
}: {
  trigger: ReactNode;
  children: ReactNode;
  ariaLabel: string;
  /** When true, the trigger button fills its flex container's available width rather than
   * sizing to its content — needed when the trigger itself contains a `truncate`d child (the
   * status line's file-path popover), since `truncate` only clips against a REAL width, and a
   * plain `inline-flex` sizes to its content's intrinsic (untruncated) width instead of the
   * space actually available. */
  fill?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocMousedown(e: MouseEvent) {
      if (rootRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    }
    function onEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocMousedown);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onDocMousedown);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  return (
    <span ref={rootRef} className={`relative inline-flex min-w-0 ${fill ? "w-full" : ""}`}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={`inline-flex min-w-0 cursor-pointer items-center rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${fill ? "w-full" : "max-w-full"}`}
      >
        {trigger}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={ariaLabel}
          className="absolute bottom-full left-0 z-dialog mb-2 min-w-[220px] rounded-control border border-border bg-bg-raised p-2.5 text-xs text-text-muted shadow-[var(--shadow-medium)]"
        >
          {children}
        </div>
      ) : null}
    </span>
  );
}

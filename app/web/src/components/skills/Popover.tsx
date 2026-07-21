import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface PopoverPosition {
  left: number;
  top: number;
  placement: "above" | "below";
}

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
  tabIndex,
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
  /** Rows use roving tabindex, so their auxiliary popovers only join the natural Tab order
   * for the active row. Status-line popovers leave this undefined and remain normally tabbable. */
  tabIndex?: number;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }

    function updatePosition() {
      const triggerElement = triggerRef.current;
      const popoverElement = popoverRef.current;
      if (!triggerElement || !popoverElement) return;

      const triggerRect = triggerElement.getBoundingClientRect();
      if (
        triggerRect.bottom <= 0 ||
        triggerRect.top >= window.innerHeight ||
        triggerRect.right <= 0 ||
        triggerRect.left >= window.innerWidth
      ) {
        setOpen(false);
        return;
      }
      const popoverRect = popoverElement.getBoundingClientRect();
      const margin = 8;
      const gap = 8;
      const maxLeft = Math.max(margin, window.innerWidth - popoverRect.width - margin);
      const left = Math.min(Math.max(margin, triggerRect.left), maxLeft);
      const aboveTop = triggerRect.top - popoverRect.height - gap;
      const belowTop = triggerRect.bottom + gap;
      const fitsAbove = aboveTop >= margin;
      const placement = fitsAbove ? "above" : "below";
      const preferredTop = placement === "above" ? aboveTop : belowTop;
      const maxTop = Math.max(margin, window.innerHeight - popoverRect.height - margin);
      const top = Math.min(Math.max(margin, preferredTop), maxTop);

      setPosition((current) =>
        current?.left === left && current.top === top && current.placement === placement
          ? current
          : { left, top, placement },
      );
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updatePosition);
    if (triggerRef.current) observer?.observe(triggerRef.current);
    if (popoverRef.current) observer?.observe(popoverRef.current);

    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      observer?.disconnect();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDocMousedown(e: MouseEvent) {
      if (
        rootRef.current?.contains(e.target as Node) ||
        popoverRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setOpen(false);
    }
    function onEscape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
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
        ref={triggerRef}
        type="button"
        tabIndex={tabIndex}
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
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label={ariaLabel}
              data-placement={position?.placement}
              style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                visibility: position ? "visible" : "hidden",
                maxWidth: "calc(100vw - 16px)",
                transformOrigin: position?.placement === "above" ? "bottom left" : "top left",
              }}
              className="fixed z-[var(--z-dialog)] min-w-[220px] rounded-control border border-border bg-bg-raised p-2.5 text-xs text-text-muted shadow-[var(--shadow-medium)]"
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}

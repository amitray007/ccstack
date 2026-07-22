import { useEffect, useRef } from "react";

/**
 * Undo toast — panel-and-table-patterns.md §6's "optimistic + undo" pattern for a single
 * skill toggle. W2 (app/web/src/hooks/useSkillOverrideToggle.ts) is this shell's real caller:
 * every skillOverrides write shows this toast with a working Undo that re-runs the inverse
 * write through the same dry-run/apply path, never a cache-only revert.
 *
 * Accessibility requirements this pins down (both easy to get wrong, per the research):
 *   - `role="status"` (implicitly polite), NEVER `aria-live="assertive"` for a routine
 *     confirmation — assertive is reserved for things that must interrupt.
 *   - The live region must exist in the DOM BEFORE content is injected, or nothing is
 *     announced (Radix #3634 shipped toasts defaulting to aria-live="off" for this exact
 *     reason). This component is always mounted (App.tsx renders it unconditionally); only
 *     its content/visibility toggles, never its presence.
 */
export interface UndoToastState {
  message: string;
  onUndo?: () => void;
}

const AUTO_DISMISS_MS = 4000; // Sonner's default, cited in the research.

export function UndoToast({
  toast,
  onDismiss,
}: {
  toast: UndoToastState | null;
  onDismiss: () => void;
}) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!toast) return;
    timerRef.current = setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);

  return (
    // Always in the DOM (per the Radix #3634 lesson above) — visibility is a class, not
    // conditional mounting, so the accessibility tree already has this node registered.
    <div
      role="status"
      aria-live="polite"
      className={[
        // bottom-10 (40px), not bottom-6 (24px): the app frame's status bar is a fixed 28px
        // row pinned to the viewport bottom (App.tsx's grid-rows-[1fr_28px]) — bottom-6 put
        // the toast's bottom edge right at the status bar's top edge, reading as a collision
        // in testing. 40px clears the status bar with a visible gap above it.
        "fixed bottom-10 left-1/2 z-[var(--z-toast)] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-panel border border-border bg-bg-raised px-4 py-2.5 shadow-[var(--shadow-medium)] transition-opacity duration-200 ease-out",
        toast ? "opacity-100" : "pointer-events-none opacity-0",
      ].join(" ")}
      onMouseEnter={() => {
        if (timerRef.current) clearTimeout(timerRef.current);
      }}
      onMouseLeave={() => {
        if (toast) timerRef.current = setTimeout(onDismiss, AUTO_DISMISS_MS);
      }}
      onFocusCapture={() => {
        if (timerRef.current) clearTimeout(timerRef.current);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget) && toast) {
          timerRef.current = setTimeout(onDismiss, AUTO_DISMISS_MS);
        }
      }}
    >
      {toast ? (
        <>
          <span className="min-w-0 break-words text-ui text-text">{toast.message}</span>
          {toast.onUndo ? (
            <button
              type="button"
              onClick={() => {
                toast.onUndo?.();
                onDismiss();
              }}
              className="text-ui font-medium text-text underline decoration-text-faint underline-offset-2 hover:decoration-text"
            >
              Undo
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

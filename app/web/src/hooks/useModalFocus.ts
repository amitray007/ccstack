import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/** Minimal modal focus contract shared by the three existing dialogs. */
export function useModalFocus({
  open,
  dialogRef,
  initialFocusRef,
  onClose,
  canClose = true,
  restoreFocus = true,
}: {
  open: boolean;
  dialogRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  canClose?: boolean;
  /** Pointer-dismissed surfaces can opt out so programmatic restoration does not paint a
   * persistent focus-visible ring. Keyboard dismissal should keep the default. */
  restoreFocus?: boolean;
}) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const canCloseRef = useRef(canClose);
  const restoreFocusRef = useRef(restoreFocus);
  onCloseRef.current = onClose;
  canCloseRef.current = canClose;
  restoreFocusRef.current = restoreFocus;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const frame = requestAnimationFrame(() => {
      const first = dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (initialFocusRef?.current ?? first ?? dialogRef.current)?.focus();
    });

    function onKeyDown(e: KeyboardEvent) {
      const dialog = dialogRef.current;
      if (!dialog) return;

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (canCloseRef.current) onCloseRef.current();
        return;
      }

      if (e.key !== "Tab") return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
      if (restoreFocusRef.current) previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [open, dialogRef, initialFocusRef]);
}

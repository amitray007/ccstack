import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  floatingMenuPosition,
  type FloatingMenuPosition,
} from "../../lib/floating-menu-position";

/**
 * The `⋯` overflow menu — W3C APG menu-button pattern
 * (https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/), verbatim per
 * panel-and-table-patterns.md §6. Currently dead in the shipped UI (item 7 of the unit brief);
 * this is the fix.
 *
 * Keyboard contract:
 *   Enter/Space  — open, focus first item
 *   ArrowUp      — open, focus LAST item
 *   ArrowDown/Up — move focus while open
 *   Escape       — close AND return focus to the trigger
 *   Home/End     — jump to first/last item
 *   [a-z0-9]     — typeahead, jumps to next item starting with that character
 *
 * The trigger opens on click, after the pointer has completed its press. Opening on mousedown
 * caused a clamped, upward-flipped menu to appear under the pointer before mouseup; the click
 * then landed on "Open panel" and immediately replaced the menu with the editor. The trigger
 * stays in the DOM and in the tab order at all times — never hover-only (WCAG 2.1.1).
 */
export interface OverflowMenuItem {
  key: string;
  label: string;
  onSelect: () => void;
  /** Destructive items render last and in --danger, per Polaris convention (cited in
   * panel-and-table-patterns.md §6) — rare destructive styling keeps it meaningful. */
  destructive?: boolean;
  disabled?: boolean;
}

export function OverflowMenu({
  items,
  ariaLabel,
  tabIndex,
}: {
  items: OverflowMenuItem[];
  ariaLabel: string;
  tabIndex?: number;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [position, setPosition] = useState<FloatingMenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Destructive items last (Polaris convention) — sort once, not a mutation of caller order.
  const ordered = useMemo(
    () => [...items.filter((i) => !i.destructive), ...items.filter((i) => i.destructive)],
    [items],
  );

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }

    function updatePosition() {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;

      const triggerRect = trigger.getBoundingClientRect();
      if (
        triggerRect.bottom <= 0 ||
        triggerRect.top >= window.innerHeight ||
        triggerRect.right <= 0 ||
        triggerRect.left >= window.innerWidth
      ) {
        // A portalled menu must not remain floating after its owning row scrolls away.
        setOpen(false);
        return;
      }
      const menuRect = menu.getBoundingClientRect();
      const next = floatingMenuPosition(
        triggerRect,
        menuRect,
        { width: window.innerWidth, height: window.innerHeight },
      );
      setPosition((current) =>
        current?.left === next.left &&
        current.top === next.top &&
        current.placement === next.placement &&
        current.maxHeight === next.maxHeight
          ? current
          : next,
      );
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    // Capture scroll events from every possible scrolling ancestor. The menu lives in a
    // portal, so it must follow its trigger rather than the document's scroll position.
    window.addEventListener("scroll", updatePosition, true);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updatePosition);
    if (triggerRef.current) observer?.observe(triggerRef.current);
    if (menuRef.current) observer?.observe(menuRef.current);

    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      observer?.disconnect();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (activeIndex !== null) itemRefs.current[activeIndex]?.focus();

    function onDocMousedown(e: MouseEvent) {
      if (
        menuRef.current?.contains(e.target as Node) ||
        triggerRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setOpen(false);
    }
    document.addEventListener("mousedown", onDocMousedown);
    return () => document.removeEventListener("mousedown", onDocMousedown);
  }, [open, activeIndex]);

  function openMenu(focusIndex: number) {
    setOpen(true);
    setActiveIndex(focusIndex);
  }

  function closeMenu(returnFocus: boolean) {
    setOpen(false);
    setActiveIndex(null);
    if (returnFocus) triggerRef.current?.focus();
  }

  function onTriggerKeyDown(e: KeyboardEvent) {
    // stopPropagation so the SAME keydown doesn't also reach SkillsScreen's document-level
    // row-navigation listener underneath the trigger (same reasoning as onMenuKeyDown below).
    if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      openMenu(ordered.length - 1);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      openMenu(0);
    }
  }

  function onMenuKeyDown(e: KeyboardEvent) {
    // stopPropagation on every key this menu handles — without it, the SAME keydown bubbles
    // to SkillsScreen's document-level useSkillsKeyboard listener, which reads ArrowDown/j/k/
    // Space/Enter as ROW navigation. A menuitem button doesn't match that hook's
    // isFormField check (it's a <button>, not an <input>/<textarea>/contenteditable), so
    // without stopping propagation here, opening the menu and pressing ArrowDown moved the
    // roving row focus underneath the still-open menu instead of moving the menu selection.
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex((i) => (i === null ? 0 : Math.min(i + 1, ordered.length - 1)));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex((i) => (i === null ? ordered.length - 1 : Math.max(i - 1, 0)));
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex(0);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      setActiveIndex(ordered.length - 1);
      return;
    }
    if (e.key === "Tab") {
      e.stopPropagation();
      closeMenu(false);
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      // Let the menuitem's own onClick fire (native button activation on Enter/Space) but
      // don't let it ALSO reach the row-list's global Enter/Space handling underneath.
      e.stopPropagation();
      return;
    }
    // Printable-character typeahead — jump to next item whose label starts with the char.
    if (e.key.length === 1 && /[a-zA-Z0-9]/.test(e.key)) {
      e.stopPropagation();
      const ch = e.key.toLowerCase();
      const start = (activeIndex ?? -1) + 1;
      const n = ordered.length;
      for (let offset = 0; offset < n; offset++) {
        const idx = (start + offset) % n;
        if (ordered[idx]?.label.toLowerCase().startsWith(ch)) {
          setActiveIndex(idx);
          break;
        }
      }
    }
  }

  return (
    <span className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        tabIndex={tabIndex}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          if (open) closeMenu(false);
          else openMenu(0);
        }}
        onKeyDown={onTriggerKeyDown}
        className="touch-icon-target group flex h-6 w-6 items-center justify-center active:scale-[0.97] focus-visible:outline-none"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-active group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus">
          ⋯
        </span>
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={ariaLabel}
              onKeyDown={onMenuKeyDown}
              data-placement={position?.placement}
              style={{
                left: position?.left ?? 0,
                top: position?.top ?? 0,
                maxHeight: position?.maxHeight,
                visibility: position ? "visible" : "hidden",
              }}
              className="fixed z-[var(--z-dialog)] min-w-[180px] overflow-y-auto rounded-control border border-border bg-bg-raised py-1 shadow-[var(--shadow-medium)]"
            >
              {ordered.map((item, i) => (
                <button
                  key={item.key}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  role="menuitem"
                  type="button"
                  tabIndex={-1}
                  disabled={item.disabled}
                  onClick={() => {
                    item.onSelect();
                    closeMenu(true);
                  }}
                  className={[
                    "touch-control flex h-8 w-full items-center px-3 text-left text-ui",
                    "focus:outline-none focus-visible:bg-bg-active",
                    item.disabled
                      ? "cursor-not-allowed text-text-faint"
                      : "hover:bg-bg-hover",
                    item.destructive && !item.disabled ? "text-danger" : "text-text-muted",
                  ].join(" ")}
                >
                  {item.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}

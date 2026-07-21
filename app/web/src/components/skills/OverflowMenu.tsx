import { useEffect, useRef, useState, type KeyboardEvent } from "react";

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
 * Trigger opens on `mousedown`, not `click` (Rauno: click fires on mouseup and reads as lag).
 * The trigger stays in the DOM and in tab order at all times — never hover-only (WCAG 2.1.1) —
 * it may be visually de-emphasised until hover/focus, but a keyboard user must be able to tab
 * to it and see it.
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

export function OverflowMenu({ items, ariaLabel }: { items: OverflowMenuItem[]; ariaLabel: string }) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Destructive items last (Polaris convention) — sort once, not a mutation of caller order.
  const ordered = [...items.filter((i) => !i.destructive), ...items.filter((i) => i.destructive)];

  useEffect(() => {
    if (!open) return;
    if (activeIndex !== null) itemRefs.current[activeIndex]?.focus();

    function onDocMousedown(e: MouseEvent) {
      if (menuRef.current?.contains(e.target as Node) || triggerRef.current?.contains(e.target as Node)) return;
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
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      openMenu(0);
    } else if (e.key === "ArrowUp") {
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
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        // mousedown, not click — per Rauno's guidance cited in the research: click fires on
        // mouseup and the delay reads as lag for a menu trigger.
        onMouseDown={(e) => {
          e.preventDefault();
          if (open) closeMenu(false);
          else openMenu(0);
        }}
        onKeyDown={onTriggerKeyDown}
        className="flex h-6 w-6 items-center justify-center rounded-control text-text-faint hover:bg-bg-active hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        ⋯
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={ariaLabel}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 top-7 z-dialog min-w-[180px] rounded-control border border-border bg-bg-raised py-1 shadow-[var(--shadow-medium)]"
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
                "flex h-8 w-full items-center px-3 text-left text-ui",
                "focus:outline-none focus-visible:bg-bg-active",
                item.disabled ? "cursor-not-allowed text-text-faint" : "hover:bg-bg-hover",
                item.destructive && !item.disabled ? "text-danger" : "text-text-muted",
              ].join(" ")}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}

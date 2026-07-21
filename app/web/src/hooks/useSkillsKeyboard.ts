import { useEffect, useRef } from "react";
import { skillPathFromActiveElement } from "../lib/skill-row-focus";

/**
 * The keyboard layer — item 2 of the unit brief. The status bar has advertised `j/k navigate
 * · space toggle · ⏎ open` since before this unit; none of it worked (skills-gaps.md #12,
 * skills-rework-critique.md's second headline gap). This hook wires the global listener; the
 * actual focus-index state and row list live in SkillsScreen.tsx (it owns what "the focused
 * row" means, since that depends on the current filtered + flattened row order).
 *
 * Contract:
 *   j / ArrowDown   — move focus to the next visible row (traverses across collapsed sections
 *                      because it walks the FLATTENED visible-row list, not per-section state)
 *   k / ArrowUp     — move focus to the previous visible row
 *   Enter           — open the panel for the focused row
 *   Escape          — close the panel, return focus to the row (if the panel is open);
 *                      otherwise no-op here (search-input Escape is handled locally so this
 *                      hook never fights the input for the key)
 *   Space           — toggle the focused row on<->off (W2: a real skillOverrides write, via
 *                      SkillsScreen's onToggle handler; a plugin-skill row instead shows an
 *                      explanation, since skillOverrides can't reach it)
 *   /               — focus the search input
 *
 * Does NOT trap keys inside the search input: every handler below bails out early when the
 * event's target is the search input (except `/` itself opening it and Escape blurring it),
 * so typing "j" while searching types the letter j, not "move down".
 *
 * IMPORTANT — the document listener is attached exactly ONCE (empty effect deps), so it must
 * never close over a stale `handlers` object. `handlersRef` is updated on every render and the
 * listener always reads through the ref, so onNext/onPrev/etc. always see the CURRENT
 * `focusedPath`/`visibleRows` from SkillsScreen rather than whatever they were on first mount
 * (the bug this fixes: without the ref, j/k would move focus exactly once and then appear
 * completely dead, because every keypress after the first re-ran the first render's closure).
 */
export interface SkillsKeyboardHandlers {
  onNext: (focusedPath: string | null) => void;
  onPrev: (focusedPath: string | null) => void;
  onOpen: (focusedPath: string | null) => void;
  onEscape: () => void;
  onToggle: (focusedPath: string | null) => void;
  onFocusSearch: () => void;
  /** The search input's own ref-holding element, so we know when NOT to intercept keys. */
  isSearchFocused: () => boolean;
}

export function useSkillsKeyboard(handlers: SkillsKeyboardHandlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const h = handlersRef.current;
      const searchFocused = h.isSearchFocused();

      if (e.key === "Escape") {
        // Layered UI owns its own Escape. Let the topmost dialog/menu/popover close without
        // also closing the editor panel underneath it in the same keypress.
        if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) {
          return;
        }
        // Escape always works, even inside search — it's the universal "back out" key and
        // the search input has its own separate Escape-to-clear-then-blur behavior handled
        // by the input's own onKeyDown, which fires before this document-level listener only
        // if it calls stopPropagation. We still forward to onEscape as the fallback path
        // (closing the panel) so Escape is never a dead key anywhere on the screen.
        h.onEscape();
        return;
      }

      if (searchFocused) {
        // Don't trap keys inside the search input — every other key types normally.
        if (e.key === "/") return; // let '/' be typeable in search too
        return;
      }

      // Don't hijack keys while any other input/textarea/contenteditable has focus (e.g. a
      // future frontmatter field) — only intercept when focus is on the row list itself.
      const active = document.activeElement;
      const isFormField =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);
      if (isFormField) return;

      // Real DOM focus is authoritative. React's roving-tabindex state only decides which
      // row participates in the natural Tab order; it must not decide which row Enter/Space
      // acts on because focus can arrive through Tab, .focus(), restored dialog focus, or a
      // screen reader without first passing through j/k. Interactive descendants resolve to
      // null so their native button behavior remains the sole owner of Enter/Space.
      const focusedPath = skillPathFromActiveElement(active);
      const isInteractiveControl =
        active instanceof HTMLElement &&
        active.matches('button, a[href], select, summary, [role="button"], [role="menuitem"]');
      if (isInteractiveControl && !focusedPath) return;

      switch (e.key) {
        case "j":
        case "ArrowDown":
          e.preventDefault();
          h.onNext(focusedPath);
          break;
        case "k":
        case "ArrowUp":
          e.preventDefault();
          h.onPrev(focusedPath);
          break;
        case "Enter":
          if (!focusedPath) return;
          e.preventDefault();
          h.onOpen(focusedPath);
          break;
        case " ":
          if (!focusedPath) return;
          e.preventDefault();
          h.onToggle(focusedPath);
          break;
        case "/":
          e.preventDefault();
          h.onFocusSearch();
          break;
        default:
          break;
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}

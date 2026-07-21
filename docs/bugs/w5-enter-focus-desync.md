# DEFECT — `Enter` ignores rows focused by anything except `j`/`k`

**Found:** 2026-07-21 reviewing W5 (`feat/w5-sidebar-editor`, `eb557f1`).
**Severity:** medium — an accessibility and interaction bug, not data loss.
**Status:** fixed (2026-07-21).

## What happens

```js
document.querySelectorAll('[role=row]')[2].focus();  // row IS focused
// press Enter
document.querySelector('aside')                      // null — panel does not open
```

but a plain mouse click on the same row opens it immediately, and `j`/`k` followed by `Enter`
also works.

## Root cause

The keyboard layer (`useSkillsKeyboard.ts`) keeps its **own** focused-row index in React state and
resolves `Enter` against that index. `j`/`k` update it; a click updates selection directly. But
**real DOM focus arriving by any other route does not**, so the two disagree and `Enter` acts on a
stale index — or on nothing.

Routes that focus a row without going through `j`/`k`:

- `Tab` into the list (the ordinary keyboard-navigation path)
- Programmatic `.focus()`
- Browser restoring focus after an alert/dialog closes
- Screen-reader virtual cursor landing on a row

## Why it matters beyond my test

The design is keyboard-first — `design-guidelines.md` calls it "the biggest 'feels pro' lever". A
user who tabs into the list and presses `Enter` gets nothing, with no feedback explaining why. That
is precisely the class of silent no-op the project treats as a defect elsewhere (see
`skills.md` §9.1 on inert controls, and the disabled-toggle removal in `r1-skills`).

## Fix

Make DOM focus the single source of truth rather than mirroring it in state:

1. Derive the active row from `document.activeElement` (or an `onFocus` handler on each row that
   updates the index), so any focus route stays consistent.
2. Or handle `Enter` on the row element itself via `onKeyDown` instead of a document-level listener.

Option 2 was **deliberately removed** during the R1u-b rework because the row-local handler and the
global listener both fired, double-toggling the panel (open then immediately closed). So if taking
that route, the global handler must stop claiming `Enter` — one owner for the key, not two.

## Regression test

- Focus a row via `.focus()` (not `j`/`k`), press `Enter`, assert the panel opens.
- Focus via `Tab` from the search field, press `Enter`, assert the panel opens.
- Assert `Enter` opens **exactly once** — the double-fire this previously caused is the trap on the
  other side of the fix.

## Resolution

- The document keyboard listener now resolves the action target from the row that owns
  `document.activeElement`; the mirrored React path no longer decides what Enter/Space acts on.
- `onFocus` synchronizes the roving path for Tab, programmatic focus, restored focus, and
  screen-reader focus routes.
- The first visible row is the fallback `tabIndex=0` target before j/k runs and whenever filtering
  or collapsing removes the previous target.
- Interactive descendants deliberately resolve to no row action, preserving their native
  Enter/Space behavior and avoiding a second double-fire path through toggle buttons.

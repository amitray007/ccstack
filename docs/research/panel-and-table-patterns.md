# Panel & table patterns — research findings and recommendations

> Commissioned 2026-07-21 before any redesign code, per the owner's request to "research design
> standards and then start reworking". Four parallel research streams; primary sources only, with
> gaps flagged rather than padded. Companion docs: `row-anatomy.md`, `skills-rework-critique.md`.

---

## 1. The editor cannot live in the panel — this is arithmetic, not taste

Monospace advance width is ~0.6em, so `column_px = cols × font_px × 0.6`, plus ~80px of editor
chrome (line-number gutter ~40px, fold margin ~16px, padding ~20px).

| Target | Width needed |
|---|---|
| 80 cols @ 13px | **704px** |
| 100 cols @ 13px | **860px** |
| **Our panel today: 400px** | **fits 41 columns** |

**41 columns is unusable for code.** Real-world indented code (nested conditions, typed
signatures, JSX) exceeds 60–70 visible columns before any style limit applies.

**What the industry actually does** — no major product ships a narrow fixed panel as the permanent
home for a code editor:
- **GitHub** made the PR file-tree sidebar resizable after a multi-year user campaign
  ([changelog, default Jan 2026](https://github.blog/changelog/2026-01-22-improved-pull-request-files-changed-page-on-by-default/))
- **Figma** leaves the general properties panel non-resizable but made **Dev Mode's** code-adjacent
  panel resizable — they prioritised resize specifically for the code panel
- **Notion** escalates peek → **full page** rather than growing the peek
- **Raycast** ships a fixed proportional split and *declines* per-user width tuning

**Recommendation — this confirms the locked design, it does not overturn it.**
`design-guidelines.md` already splits panel (frontmatter form + content peek) from full editor
route (CodeMirror, 720px measure, `⏎`). The research independently arrives at the same split.

- Panel: **resizable, 400px default, 320px min, 720px max**, width persisted (the
  `react-resizable-panels` `autoSaveId` pattern is now table stakes).
- Sash: **4px visible, wider invisible hit zone** — VS Code's `workbench.sash.size` defaults to 4
  and is configurable 4–20, forced to 20 on touch.
- Editing a file body stays a **route**, reached by `⏎`, at the width code actually needs.

> Request #1 (expandable panel) is **approved**. Request #3's "editor mode in the sidebar" is
> **declined on evidence** — 400–720px cannot host a code editor, and the escalation path already
> exists in the design.

## 2. Grouped sections, not seven tables

Verified corpus: 7 sources — personal 53, marketing-skills 45, compound-engineering 39,
impeccable 21, superpowers 14, and **two sources with exactly 1 skill**.

- **Linear** ships per-group select-all checkboxes ([changelog](https://linear.app/changelog/issue-selection)),
  with bulk actions in a **floating bottom bar** — group and column headers stay visually stable.
- **Notion** shows a plain count on each group header plus a persistent `•••` overflow; it has a
  "hide empty groups" toggle but **nothing** for merging small non-empty groups.
- **No product documents a "merge small groups into Other" pattern.** That is white space, not a
  researched-and-rejected idea. Don't invent it: our two 1-skill sources are legitimate provenance,
  not noise.
- **Sticky headers:** `position: sticky` cannot apply to `<thead>`/`<tr>`; stick the cells. Stacked
  layers need offset `top` values (outer header `top: 0`, group header `top: <header height>`) plus
  managed `z-index` ([CSS-Tricks](https://css-tricks.com/position-sticky-and-table-headers/)). iOS
  `UITableView` pins section headers by default and pushes each off with the next — the model to
  copy for single-level stickiness.
- **ARIA:** if group headers are rows, use the [treegrid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/treegrid/)
  with `aria-expanded`.

**Recommendation:** one list, collapsible sticky sections, plain trailing counts, chevron leading.
Large groups expanded by default; **1-item groups collapsed**. Search flattens across sections;
`j/k` traverses through them. Persistent (not hover-only) `⋯` on each group header.

## 3. Bulk selection semantics

- Group-header checkbox = **select-all-in-group**, tri-state indeterminate when partial
  (Linear shipped; NN/G documents the tri-state convention).
- **Gmail's two-step disclosure** is the standard for scope: header checkbox selects what's
  visible, then an inline "Select all 174" appears. Never silently select more than is shown.
- Polaris `IndexTable` splits `promotedBulkActions` (surfaced) from `bulkActions` (overflow), and
  accepts `selectedItemsCount="All"` for the cross-page case.
- Linear's keys: `x` select, `shift+↑/↓` extend, shift-click range, `⌘A` all, `Esc` clear.

## 4. Row anatomy — see `row-anatomy.md` for detail

Three findings that change what we ship:

1. **Truncation is wrong today.** 121 of 174 names are namespaced with a shared prefix;
   end-ellipsis collapses `compound-engineering:ce-*` rows to identical strings. Middle-truncation
   is prescribed for exactly this shape ([PatternFly](https://www.patternfly.org/components/truncate/design-guidelines/),
   [iTwinUI](https://itwinui.bentley.com/docs/middletexttruncation/)).
2. **Drop the State column.** No design system publishes a sparse-column rule (a real gap — Polaris,
   Primer, Atlassian all checked). The precedent is **VS Code Source Control**, which has no state
   column at all: state is a decoration on the row.
3. **The inert toggle is an accessibility defect, not just clutter.** Disabled elements are not
   focusable, so keyboard and screen-reader users can reach neither the control nor its `title`
   explanation ([Adam Silver](https://adamsilver.io/blog/the-problem-with-disabled-buttons-and-what-to-do-instead/)).
   Plugin skills can *never* be toggled here — [Smashing's rule](https://www.smashingmagazine.com/2024/05/hidden-vs-disabled-ux/)
   makes that the **hide** case, not the disable case.

**One-line stays.** Raycast and VS Code Quick Open both ship inline dimmed descriptions rather than
stacked two-line rows; two-line roughly halves rows per viewport (~25 → ~15). Revisit only if
collapsed sections reduce effective row counts.

## 5. Icons — actions yes, information no

- **NN/G:** "most icons continue to be ambiguous"; only home, print, and magnifying glass approach
  universal. Their follow-up is titled *"Yes, Icons Need Text Labels."*
- **Hit targets:** WCAG 2.2 SC 2.5.8 (AA) requires 24×24 CSS px **or** the spacing exception — a
  24px circle centred on each undersized target must not intersect a neighbour's. That is exactly
  how dense dev toolbars stay compliant with small glyphs. macOS pointer guidance runs ~28px
  effective, well below the 44pt touch minimum.
- **Tooltip ≠ accessible name.** Tooltips wire via `aria-describedby` (a *description*); an
  icon-only control with no `aria-label` can end up with **no accessible name**, failing WCAG 4.1.2.
  Primer sets both. `title` is worse still — most screen readers ignore it, and it needs a pointer.
- **Tooltip delay:** Radix defaults to `delayDuration` **700ms** with `skipDelayDuration` **300ms**
  — slow for the first, instant while scanning a row. Adopt these.
- **Miller's 7±2 is folklore here** — it concerns recall of memorised chunks, not visible UI
  elements. There is **no primary-sourced number** for "icons before a row is unreadable"; treat any
  such figure as heuristic. PatternFly's only concrete rule: don't use an overflow menu for ≤2
  actions.

**Recommendation:** icon buttons for utility *actions* (copy path, open in editor) with
`aria-label` + tooltip. **State, scope, effect-status and inheritance stay text.** Popovers carry
tertiary detail (precedence chain, file metadata), never the per-scope toggles.

## 6. Modals, popovers, toasts — earned, not sprinkled

**The governing rule is "never use a warning when you mean undo"** (Aza Raskin, *A List Apart*):
*"The more in-your-face the warning is, the faster we'll want to get away from it (by clicking
'Okay') and the more mistakes we'll make."* NN/G says the same via habituation — *"if you cry wolf
too many times, people will stop paying attention"* — and notes that generic confirmations
"entirely defeat the confirmation's protective purpose."

**Apple HIG gives the cleanest decision rule**, and it is worth quoting because it settles most of
our cases: *"Avoid displaying alerts for common, undoable actions, even when they're destructive…
However, when people take an uncommon destructive action that they can't undo, it's important to
display an alert."*

So confirmation is warranted only when an action is **(a) uncommon, (b) irreversible, and/or
(c) affects things beyond the user's own immediate object.**

Applied to ccstack:

| Action | Pattern | Why |
|---|---|---|
| Toggle a single skill | **Optimistic + undo toast** | Common, trivially reversible. A confirm here trains the user to click through the one that matters |
| **Disable a source** (plugin) | **Confirm modal, enumerating the cascade** | Meets all three tests: uncommon, affects **43 agents / 4 hooks / an MCP server** beyond the screen you're on |
| Bulk-disable 53 personal skills | **Confirm + dry-run diff** | Uncommon and high-volume; the diff *is* the confirmation |
| Delete a personal skill | **Confirm** (later, W-series) | Irreversible file deletion |

**Undo is the backstop, not the modal.** Linear's model — optimistic delete, `⌘Z` to undo, plus a
30-day recovery archive — is architecturally what we want. Gmail's undo-send default is **10s**;
Sonner's default toast duration is **4000ms** and pauses on hover and when the tab is hidden.

**Toast caveats worth respecting:**
- Rauno's guideline: *"Display feedback relative to its trigger: show a temporary inline checkmark
  on a successful copy, not a notification."* Not every success needs a toast — "Copy path" should
  flash inline.
- Use `role="status"` (implicitly polite) rather than hand-rolling `aria-live`; **never
  `assertive`** for routine confirmations. The live region must exist in the DOM *before* content
  is injected, or nothing is announced — a known bug class (Radix #3634 shipped toasts defaulting
  to `aria-live="off"`).

**Overflow menu (`⋯`) — our dead control.** Keyboard contract from the
[W3C APG menu-button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/): `Enter`/`Space`
open and focus the first item, `↑` opens focused on the *last*, `↓`/`↑` move, `Esc` closes **and
returns focus to the trigger**, `Home`/`End` jump, and printable characters typeahead. Open on
`mousedown`, not `click` (Rauno) — `click` fires on mouseup and reads as lag.

The trigger may be visually de-emphasised until hover, but it **must remain in the DOM and in tab
order, and must appear on keyboard focus** — hover-only fails WCAG 2.1.1 outright. Polaris:
destructive items go **last**, and destructive styling stays rare or it stops signalling danger —
which suits our monochrome palette, where the one red item is unmistakable.

Everything else in request #8 is chrome in search of a purpose.

## 7. What this means for the request list

| # | Request | Verdict |
|---|---|---|
| 1 | Expandable panel | **Approved** — 400 default / 320 min / 720 max, persisted |
| 2 | Description size | **Done** — 12px, verified by computed style |
| 3 | Icon-dense panel + editor in sidebar | **Split**: icons for actions yes; editor-in-panel **declined on arithmetic** (41 cols) |
| 4 | Research first | **Done** — this doc + 2 companions |
| 5 | Grouped tables | **Approved as sections**, not seven tables; asymmetric group headers |
| 6 | CRUD over sources | **Deferred** — source CRUD is plugin management, belongs on the Plugins screen |
| 7 | Row rethink | **Approved**, but state stays visible (not hover-revealed) and the column is dropped |
| 8 | Modals/popovers/toasts | **Two approved** (cascade confirm, undo toast); rest deferred |

**Added, outranking #6 and #8:** per-scope toggle rows (the design's "killer control", currently a
stub) and the keyboard layer (`j/k`, `space`, `⏎`, `Esc` — advertised in the status bar, entirely
dead).

## Gaps — stated honestly
- No published Linear row height or tooltip delay; do not cite numbers for either.
- No design system publishes a sparse-column rule, nor a small-group merge pattern.
- No primary-sourced threshold for icon count per row.
- Exact Primer IconButton px per variant not pinned down.

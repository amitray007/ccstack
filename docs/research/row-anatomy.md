# Row anatomy research — sparse columns, truncation, one vs two lines

> Commissioned 2026-07-21 as part of the Skills rework. Cited primary sources only; gaps in
> the published literature are flagged rather than padded.

## 1. Truncation — we are doing it wrong, and it is measurable

**Finding:** end-ellipsis truncation destroys the distinguishing information in our identifiers.
**121 of 174 skills (70%) are namespaced** (`plugin:skill`), so they share a long, low-information
prefix and differ only in the suffix.

What we ship today vs what the pattern libraries prescribe:

| End-truncated (current) | Middle-truncated (prescribed) |
|---|---|
| `compound-engineering:ce-agent-nati…` | `compound-enginee…ive-architecture` |
| `compound-engineering:ce-riffrec-fe…` | `compound-enginee…eedback-analysis` |
| `compound-engineering:ce-clean-gone…` | `compound-enginee…an-gone-branches` |

Every end-truncated row collapses to the same visible string. The user cannot tell them apart.

**Sources:** macOS Finder middle-truncates long names precisely because distinguishing
information sits at both ends. [PatternFly Truncate guidelines](https://www.patternfly.org/components/truncate/design-guidelines/)
and IBM's [iTwinUI MiddleTextTruncation](https://itwinui.bentley.com/docs/middletexttruncation/)
(defaults to preserving the last 6 chars) both prescribe middle truncation when strings share a
common prefix and differ at the end — exactly our shape.

**Requirement:** the full string must stay in the accessibility tree / `title`, so truncation is
a visual compromise, never data loss.

## 2. The sparse State column — remove it, don't decorate it

**No design system publishes a rule for "mostly-empty columns."** Polaris DataTable/IndexTable,
Primer DataTable, and Atlassian were checked directly; Primer's empty-state guidance covers only
full-view blankslates, not per-cell sparse values. This is a genuine gap in the published
literature, not a summary shortcut.

**The applicable precedent is VS Code**, and it is architectural: Source Control encodes state as
single-letter decorations (`U`, `A`, `M`, `D`, `C`, `R`) **on the row itself** — there is no
"State" column at all. State is a badge on the existing name.
([Staging and committing changes](https://code.visualstudio.com/docs/sourcecontrol/staging-commits))

**Leading vs trailing:** GitHub puts the status icon at the **leading** edge before the title, and
metadata trailing-right ([GitHub changelog on issue status icons](https://github.blog/changelog/2021-10-26-updates-to-our-issue-status-icons-and-colors/) —
note they moved *away* from red for "closed" because red reads as error/danger; relevant if we
were tempted to use red for "cannot toggle"). Raycast's `List.Item` formalises the same split:
icon + title + subtitle leading, `accessories` trailing.
([Raycast API: List](https://developers.raycast.com/api-reference/user-interface/list))

**Recommendation:** drop the State column. Encode state as a compact leading indicator next to
the name; keep secondary metadata trailing.

## 3. Disabled controls — the inert toggle is worse than I thought

This corroborates the critique's "inert toggles are dishonest" with a hard accessibility fact:

> **Disabled elements are not focusable**, so keyboard and screen-reader users cannot discover
> them *or any explanation attached to them*. A tooltip on a disabled control **can never fire**
> for those users.
> — [Adam Silver, "The problem with disabled buttons"](https://adamsilver.io/blog/the-problem-with-disabled-buttons-and-what-to-do-instead/)

**This is a defect in what R1u shipped.** Our plugin-skill rows render a disabled toggle whose
only explanation is a `title` tooltip — unreachable by keyboard, and it implies the control might
work later when it never can.

**The decision rule** ([Smashing, "Hidden vs. Disabled in UX"](https://www.smashingmagazine.com/2024/05/hidden-vs-disabled-ux/)):
disable when the user should know a feature exists but is *currently* unavailable; **hide when it
is simply irrelevant**. A plugin skill can *never* be toggled here — that is the hide case.

**Requirement:** omit the control; show a quiet inline reason in the row (visible text, not a
tooltip), with the two real actions in the panel.

**Also:** WCAG 2.2 SC 1.4.13 requires hover-revealed content to be dismissible, hoverable, and
persistent — and reachable by keyboard focus. Any `:hover`-only row action needs a
`:focus-within` equivalent or it fails outright. This independently kills the
"state as hover-revealed icon" idea (request #7).

## 4. One-line vs two-line — prefer the documented middle ground

**Benchmarks found:** Apple `UITableViewCell` default 44pt single-line, ~60pt for the Subtitle
(two-line) style ([Apple HIG: Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables)).
GitHub issue rows are two-line. Gmail ships three density tiers (Comfortable/Cozy/Compact), with
Compact existing specifically to maximise visible rows.
*Could not verify a published Linear row height — do not cite a number for it.*

**Scan cost is real, not free.** NNGroup's F-pattern work found users read ~20–28% of words, with
outsized attention to the first words of a line; Baymard found dense multi-attribute rows slow
users down and push them to trace with the cursor.

**The middle ground both Raycast and VS Code Quick Open ship:** description **inline and dimmed
on the same line** (`label — description`), not stacked beneath. Preserves one-line density while
still disambiguating.

**Recommendation for 174 rows:** keep one line with an inline dimmed description (which is what we
have, now at 12px), rather than adopting true two-line stacking. Two-line roughly halves rows per
viewport (~25 → ~15) and only pays off combined with collapsed-by-default plugin sections. Revisit
if sections land and the effective per-section row count drops.

## Gaps — stated honestly
- No published Linear row-height figure found.
- No Polaris/Primer/Atlassian rule on sparse/empty columns; the VS Code precedent plus general IA
  judgement is the best available grounding, not a named standard.
- Gmail's per-density pixel heights are not published.

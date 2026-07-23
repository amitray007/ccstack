# Skills screen — what shipped in R1u, what is pending

> Audited 2026-07-20 against `design-guidelines.md` "Detail panel pattern" and `plan.md`.
> R1u was scoped **read-only** on purpose, so several gaps are correct-by-design rather than
> defects. This file separates the two, because "not built yet" and "built wrong" need
> different responses.
>
> **Historical audit:** the listed implementation gaps were subsequently addressed. Use
> [`completion-review.md`](completion-review.md) for current status; this file remains as the
> decision and iteration record for the original Skills slice.

## The panel is missing its central control

`design-guidelines.md` specifies **one toggle row per scope** — Global plus each linked project —
with inheritance shown as quiet text ("inherits global" / "local override"). That is described in
the design as *"the killer control"*.

What shipped is a **single hardcoded `Global` row**. The data behind it is real (the effective
state with `winningSource` provenance), but the multi-scope view is not rendered, so the panel
cannot answer the question the app exists to answer: *what is this skill's state in each place?*

**This is a genuine gap, not a scope decision.** Reading per-scope state is a read operation and
belongs in R1u. It is the highest-value fix on this list.

## Editing — the design does NOT put a full editor in the panel

Worth stating plainly, since it is easy to assume otherwise from looking at the panel:

| Panel (400px) | Full editor |
|---|---|
| **Content peek** — read-only preview with a fade | Opens as its **own route** via `⏎` |
| Frontmatter **as a form** — validated fields, not raw YAML | CodeMirror 6, 720px measure |

So "an editable view of the file" is right as a goal, but it is a **separate route**, not the
panel. The panel edits *frontmatter fields*; the editor edits *the file*. Neither exists yet:

- **Content peek** is currently a text stub. No content endpoint exists — `/api/skills` returns
  metadata only, deliberately, since embedding 174 file bodies would bloat the payload. Needs
  `GET /api/skills/:id/content`.
- **Full editor route** is unbuilt. CodeMirror 6 is in the stack (D8) but not yet a dependency.
- **Frontmatter fields render as disabled inputs**, correct for a read-only unit.

## Full inventory

| # | Item | Status | Correct for R1u? |
|---|---|---|---|
| 1 | **Per-scope toggle rows** | Single hardcoded "Global" row | **No — read-side gap** |
| 2 | Content peek | Text stub; no content endpoint | Partly — the *read* belongs here |
| 3 | Full editor route (`⏎`) | Not built | Yes — editing is W-series |
| 4 | Frontmatter form fields | Render, disabled | Yes |
| 5 | `Open in editor` button | Present, does nothing | **No — should work or not render** |
| 6 | `Adopt into truth repo` | Present, does nothing | Yes — needs the truth repo (later) |
| 7 | `Disable everywhere` (danger) | Missing entirely | Yes — a write action |
| 8 | Toggle writes | Inert, explained | Yes — W2 |
| 9 | `New skill` button | Present, disabled | Yes |
| 10 | Model override field | Missing | Minor — `design-guidelines` lists it |
| 11 | Esc closes panel | Not wired | **No — pure interaction** |
| 12 | `j/k` / `space` / `⏎` keyboard | Status bar advertises them; none work | **No — the design is keyboard-first** |
| 13 | Sort / grouping | None — 174 rows in one flat list | Not specified, but 174 rows needs it |

## What to do next

**Fold into a follow-up read unit (R1u-b)** — all read-side, no writes, so it stacks cleanly:
1. Per-scope toggle rows with inheritance (#1) — the headline gap
2. Content peek + `GET /api/skills/:id/content` (#2)
3. Keyboard: `j/k`, `space` (no-op with explanation), `⏎`, `Esc` (#11, #12)
4. Either wire `Open in editor` or drop it until it works (#5)

**Leave for the W-series**, as planned: #3, #6, #7, #8, #9.

**Raise separately:** #13. 174 rows in a flat list is a real usability problem the mockup never
faced — it was drawn with 9 rows. Options: group by source, collapse plugin skills by default,
or add a source filter. Wants a decision before it is built.

## The general lesson

The mockup was drawn with **9 sample rows and short names**. Real data is 174 rows with 49-char
namespaced identifiers. Every gap in this list is somewhere the mockup's assumptions did not
survive contact with the corpus — which is an argument for reviewing each unit against live data
at the worst case, not the happy path.

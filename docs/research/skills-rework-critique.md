# Skills rework — independent critique + verified constraints

> Fable-model critique commissioned 2026-07-21, before any redesign work, to avoid anchoring
> on the existing mockup. Its central factual claim is **verified below** and is the single
> most important input to this rework.

## The verified fact that reframes request #5

The critique warned that "disable a whole source" on the Skills screen has effects **outside**
the Skills screen. Measured against the real install paths in `installed_plugins.json`:

| Plugin | Skills | Also provides |
|---|---|---|
| `compound-engineering` | 39 | **43 agents** |
| `superpowers` | 14 | **4 hooks** |
| `shopify-plugin` | 16 | **an MCP server** |
| `pr-review-toolkit` | — | 6 agents, 1 command |
| `commit-commands` | — | 3 commands |
| `marketing-skills` | 45 | — |

**Disabling `compound-engineering` from a Skills screen would silently remove 43 agents.**
That is not a bulk skill operation; it is a cross-surface config change that happens to be
initiated from a list of skills.

**Consequence:** a group-header "disable source" control is only honest if it enumerates
everything the plugin provides before applying — a confirm modal listing skills + agents +
hooks + MCP, routed through the normal dry-run diff. This is the strongest argument for
modals in request #8, and it arrived from a risk nobody had raised.

## Where the critique disagrees with the owner — and I agree with it

### #5 grouping: right instinct, wrong rendering
Per-source grouping is correct, because **the source IS the control boundary** for 70% of the
corpus. But render it as **one list with collapsible sticky sections**, not seven bordered
tables. Seven tables fragment the single left edge that `design-guidelines.md` calls "the #1
amateur tell", and two of our sources have exactly one skill — a full table apparatus around
one row.

Critically, **group headers must not be identical**:
- Plugin source → "Disable plugin" (one `enabledPlugins` write, `/reload-plugins`, + the
  cascade confirm above)
- Personal source → **not a toggle.** "Disable all personal skills" is 53 discrete
  `skillOverrides` writes — a bulk operation needing a dry-run, not a switch.

Identical toggles on every header would paper over the `enabledPlugins`/`skillOverrides`
asymmetry. Grouping is the only structure that can express it honestly.

### #7 state-as-hover-icon: wrong twice
Hover-only reveal breaks the keyboard-first rule, and **state is primary information** — it
must be visible, not discoverable. The real fix for the 70%-empty column is that grouping makes
rows uniform *within* a section: personal rows all have toggles, plugin rows have none. The
inconsistency dissolves per-group instead of needing a cleverer cell.

### Inert toggles are dishonest — omit them
A toggle that looks like the working ones but does nothing erodes trust in the 30% that work.
Honest presentation is **absence of a control** plus a quiet source chip, with the two real
actions (disable plugin / adopt into truth repo) in the panel.
*(This reverses what R1u shipped, which I approved. The critique is right.)*

### #3 icons: compress actions, never information
Icon buttons for utility **actions** (copy path, open in editor) are fine — the guidelines
already mandate `aria-label` on icon-only controls, so the system anticipated them. What must
stay text: **state, scope, effect-status, inheritance**. Popovers are right for tertiary detail
(precedence chain, file metadata) and wrong for the killer control.

**And #1 largely dissolves #3.** If the panel can expand, you don't need to crush it with
icons. Do the expandable panel first, then see how much icon density is actually needed.

### #6 and #8: premature
- **#6 CRUD over sources** is plugin/marketplace management — it belongs on the **Plugins**
  screen, not Skills. Skill CRUD beyond new/delete-personal is W-series per the plan.
- **#8 "make use of modals/popovers/toasts"** as a goal produces sprinkled chrome. The
  patterns that survive are the ones that fall out of a real need: an undo-toast for optimistic
  toggle rollback, and the cascade confirm modal above.

### The editor belongs in a route, not the panel
"Sidebar will host an editor mode" re-litigates a settled decision. `design-guidelines.md`
deliberately splits **panel** (frontmatter as form + content peek) from **full editor route**
(CodeMirror, 720px measure, `⏎`). A 640px panel editing file bodies is a worse editor than the
route and a worse panel than 400px. Widen the panel for the form and the peek; keep the editor
a route.

## What the owner's list is missing — and it matters more than #6 and #8

1. **Per-scope toggle rows** — `skills-gaps.md`'s headline gap. The design calls this "the
   killer control" and it is currently a hardcoded "Global" stub.
2. **The keyboard layer** — `j/k`, `space`, `⏎`, `Esc` are advertised in the status bar and
   **none of them work**, in a design whose guidelines call keyboard-first "the biggest 'feels
   pro' lever".

> A rework that redraws tables while the central control and all keyboard interaction stay dead
> is polishing the wrong surface.

## Standing rule from this exercise

Whatever gets drawn must be rendered against **all 174 rows with worst-case names** before
approval. The 9-row mockup failure has now cost two review cycles (the floating-card frame, and
the column overlap). This is R6's companion: R6 says take the frame from the full render; this
says validate it against the full corpus.

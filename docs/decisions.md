# Decisions log

> Owner decisions that amend or extend the locked docs (`spec.md`, `design-guidelines.md`).
> Each entry states the decision, why, and what it changes. Newest first.
> Research backing lives in `docs/formats/` — see `formats/README.md` §1 for the findings
> that forced D1–D4.

---

## D12 — Source headers control skills, one click at a time · 2026-07-22

**Owner decision.** Every skill-source header exposes one direct bulk action: **Disable all**
when any skill in the source is active, and **Enable all** when every skill is off. The action is
immediate and reversible through Undo; it does not open a confirmation modal.

For plugin sources, this action controls the source's **skills only**. It deliberately does not
disable the plugin itself, because doing so would also remove unrelated agents, hooks, commands,
and MCP servers. Whole-plugin enablement remains a separate plugin-management concern.

**Consequences.** D9's asymmetric header controls and confirm-first bulk interaction are
superseded. The implementation still dry-runs and applies the full diff, but that safety work is
behind the single click. Plugin skills use managed shadows where native plugin files cannot be
edited, and enabling the source removes those shadows to restore native behavior.

---

## D11 — Textarea editor with Pierre's chrome · 2026-07-21

**Decision.** The sidebar editor is a **transparent `<textarea>` over a highlighted `<pre>`**,
wearing **Pierre's editor chrome** rebuilt over our monochrome tokens. No editor framework.

**How we got here, because the reasoning inverted twice.**

1. Research recommended **CodeMirror 6** (172 KB measured, byte-faithful, and
   `yamlFrontmatter({content: markdown()})` is a built-in — our exact content shape is
   first-class). I agreed with that against my own earlier draft, because it found the flaw in
   the textarea approach: `react-simple-code-editor` is unmaintained since 2024-07, and caret
   alignment between the transparent textarea and the highlight layer breaks on font fallback
   and tabs.
2. The owner then asked for the editor to **look like Pierre's viewer**, and clarified that
   **diffing is not needed — only the look**.

That second point changed the question. We are no longer choosing a framework whose appearance we
then fight; we are choosing a **text input to sit inside chrome we already control**. CodeMirror
would mean re-implementing Pierre's chrome inside its extension system — strictly more work for an
appearance we can already produce. A plain textarea is the only option where the rendered
appearance is **entirely ours to define**, which is now the requirement rather than a nice-to-have.

**We take the look, not the dependency.** `@pierre/diffs` is Apache-2.0 and real, but it is a
**read-only viewer** (no `editable`/`onChange`/`contentEditable` anywhere in its types) and it is
built for diffing, which we do not need. So the metrics were lifted from its stylesheet rather
than the package installed:

```
font-size 13px · line-height 20px · gap 8px
header padding-inline 16px · gutter padding-inline 1ch
grid: minmax(min-content, max-content) 1fr
```

**One deliberate divergence:** Pierre ships hue-based syntax colours
(`--diffs-added: #5ecc71`, `--diffs-modified: #69b1ff`). `design-guidelines.md` forbids an accent
hue outside diff/status, so our syntax highlighting uses **weight and lightness only**. Structure
is Pierre's; palette is ours.

**The known risk, stated plainly.** Caret alignment is the failure mode research warned about —
the textarea and the `<pre>` must agree on font, size, line-height, padding, letter-spacing,
tab-size and white-space, or the caret drifts. Tabs, font fallback and CJK/emoji are where it
breaks. The builder is instructed to **stop and say so** if it proves unworkable rather than paper
over it; CodeMirror remains the escape hatch, and the layout is library-agnostic by design.

**Also recorded:** `@pierre/trees` (file tree, virtualized, WCAG 2.1, Shiki theming) is a strong
candidate for a future truth-repo file browser, and `@pierre/diffs` is a natural fit for the
spec's Errata desired-vs-live diff screen. Both noted in `future-scope.md`, neither adopted now.

---

## D10 — The editor lives in the sidebar · 2026-07-21 (SUPERSEDES part of D9)

**Owner decision, overriding mine.** The full skill editor belongs in the **right sidebar**, which
expands to whatever width the editor needs. D9 declined this; D9 was wrong on that point.

**Where my reasoning failed.** I computed that a 400px panel fits 41 monospace columns and
concluded "the editor cannot live in the panel". The arithmetic was right; the conclusion did not
follow, because I treated the **720px max as fixed** instead of recognising it as the thing to
change. Correctly framed:

| Target | Width |
|---|---|
| 80 cols @ 13px | 704px |
| 100 cols @ 13px | 860px |
| 120 cols @ 13px | 1016px |
| **Panel at today's 720 max** | **already 82 columns** |
| 70% of a 1680px viewport | 1176px |

The panel was *already* one column short of comfortable at its current ceiling. Raising the
ceiling solves it; a separate route was never required.

**The corrected shape:** 400px default · 320px min · **max `min(1200px, 70vw)`** — viewport-relative
rather than a hard cap, so the editor gets real width on a large display and degrades sensibly on a
small one. Sash, persistence and `⌘\` are unchanged.

**What survives from D9's reasoning:** nothing about *routes*. The industry evidence I cited
(GitHub making the PR sidebar resizable, Figma making Dev Mode's code panel resizable) actually
argues **for** this — those products widened the panel rather than pushing users elsewhere. I read
that evidence as supporting a route split when it supported the opposite.

**Lesson worth keeping:** when a constraint makes a request look impossible, check whether the
constraint is a decision rather than a fact. 720px was a decision.

---

## D9 — Skills rework: sections, not tables; editor stays a route · 2026-07-21
> **§ "editor stays a route" is SUPERSEDED by D10.** The sections decision stands.

**Decision.** The Skills screen groups by source as **collapsible sections within one list**, and
the code editor **stays a separate route** rather than moving into the side panel.

**Why sections rather than seven tables.** The owner asked for "multiple grouped tabular fashion".
Research and the corpus both argue against literal separate tables: two of the seven sources have
exactly **one skill** (a full table apparatus around a single row), and seven bordered tables
fragment the single left edge `design-guidelines.md` calls "the #1 amateur tell". Sections deliver
what the request actually wanted — per-source grouping with per-source bulk control — without that
cost. Linear, Notion and GitHub Projects all group this way.

**Why the editor is not in the panel — arithmetic, not taste.** Monospace column width is
`cols × font_px × 0.6`, plus ~80px of editor chrome:

| Target | Needs |
|---|---|
| 80 cols @ 13px | 704px |
| 100 cols @ 13px | 860px |
| **Panel at 400px** | **41 columns** |

41 columns cannot host code. No major product ships a narrow fixed panel as a permanent editor
home: GitHub made the PR sidebar resizable after a multi-year campaign, Figma made Dev Mode's code
panel resizable while leaving the properties panel fixed, Notion escalates peek → full page. The
locked design already split panel (frontmatter form + peek) from editor route (720px, `⏎`); the
research arrived at that split independently.

**Group headers are asymmetric, deliberately.** Plugin source → "Disable plugin", one
`enabledPlugins` write. Personal source → **not a toggle**; "disable all" is 53 discrete
`skillOverrides` writes, a bulk operation needing a dry-run. Identical toggles would paper over
that asymmetry; this is the only structure that expresses it honestly.

**Confirm modals are earned, not sprinkled.** Apple HIG's rule: alert only for uncommon actions
that cannot be undone. So a single toggle gets optimistic-update plus an undo toast, while
disable-source gets a confirm modal — justified by the verified cascade (disabling
`compound-engineering` also removes **43 agents**; `superpowers` 4 hooks; `shopify-plugin` an MCP
server).

**Consequences.**
- Two requests were **declined on evidence**: editor-in-panel (arithmetic above) and hover-revealed
  state (hover-only fails WCAG 2.1.1, and state is primary information).
- One was **deferred**: CRUD over *sources* is plugin management and belongs on the Plugins screen.
- Two items **not on the request list were promoted above it**: the per-scope toggle rows (the
  design's "killer control", shipped as a hardcoded stub) and the keyboard layer (`j/k`, `space`,
  `⏎`, `Esc` — advertised in the status bar, entirely dead). Redrawing tables while the central
  control and all keyboard interaction stay dead would be polishing the wrong surface.
- Two defects were fixed ahead of the rework, being independent of it: middle-truncation (121 of
  174 identifiers rendered indistinguishable) and the inert toggles (an accessibility defect —
  disabled elements are not focusable, so the explanation was unreachable by the users who needed
  it).

---

## D8 — Foundation tech stack · 2026-07-20

**Decision.** Most of this was already pinned by `spec.md` §7 and agrees with the stack KB
(`~/code/projects/stack/platforms/web/defaults.md` → *Interactive app: React + Vite + TanStack*,
*Tailwind v4*). Recorded here in full so builders do not re-litigate, with the genuinely open
choices decided and reasoned.

### Already pinned — use as-is

| Layer | Choice | Source |
|---|---|---|
| Runtime | **Bun** (1.3.10 verified present) | spec §7 |
| Server | **Hono**, serving the built web app; single process | spec §7 |
| Web | **Vite + React + TypeScript** | spec §7 + KB |
| Styling | **Tailwind v4**, CSS-first `@theme` from the locked role tokens | spec §7 + KB `styling.md` |
| Data / routing | **TanStack Query + Router** | spec §7 |
| Editor | **CodeMirror 6** (markdown / YAML / JSON) | spec §7 |
| Cache | **bun:sqlite** — rebuildable, never truth | spec §3, §7 |
| Watcher | **chokidar** | spec §7 |
| Git | **plain `git` CLI** over simple-git — one less dependency, and we already shell out for `claude` | spec §7 (either allowed) |

### Decided now

**1. CLI: Bun + a hand-rolled arg parser, shipped via `bun build --compile`.**
The CLI surface is intentionally small — `ccstack [web] [start]`, `stop`, `status`, `doctor`,
and foreground `serve`, plus scoped path/port/browser flags. A framework (commander/yargs) is
more API than the whole surface needs.
`bun build --compile` produces a standalone executable, so distribution does not assume a Bun
install on the target machine. The `bin` lives in the truth repo and goes on PATH (spec §2).

*Behaviour:* resolve `ConfigRoot` (D5) → single-instance check on a stable port → start Hono on
localhost only → open the browser → cwd determines initial scope. A second invocation focuses the
running instance rather than starting a rival server.

**2. Tests: `bun test` + Playwright.**
The KB does not pin a runner, so this is a real choice. `bun test` is built in (no extra
dependency, Vitest-compatible API) and fast, which matters because **golden fixtures are the only
verification path** — there is no CLI oracle for merged settings. Playwright covers the
browser-assertion flows the spec requires (§8) and the operating manual's "verified working, not
compiles" bar. Not adding Vitest alongside `bun test`: two runners is a tax with no gain here.

**3. Validation: Zod at the boundary, and only at the boundary.**
Every config file we read is *someone else's* JSON/YAML. Zod gives parse-time errors that name
the offending field, which the Errata screen needs. But — this is the important constraint —
**parsing must never be lossy**: unknown keys are preserved byte-faithfully on round-trip
(`skills.md` §8.1, and the whole forward-compat rule in `settings.md`). So Zod *validates* and
*reports*; it never becomes the serialisation path. Writes go back through the original text
where possible.

**4. YAML/JSON handling: `yaml` (eemeli) for frontmatter, and a comment-preserving JSON path.**
Frontmatter must survive block scalars, unicode, CRLF, and unknown keys. `settings.json` files
are git-tracked, so a reformat is a noisy team diff — writes preserve key order and formatting,
and JSONC/trailing commas must not crash the reader.

**5. Icons: Lucide.** KB default, and it resolved from "undecided" to "drafted" this month.
Monochrome line icons suit the locked no-accent design.

**6. Components: KB default first, hand-roll where the design demands it** (owner decision).
**shadcn/ui on Base UI** is the default and we follow it — so this is *not* a KB deviation and
needs no ADR. Where a control genuinely has no library equivalent, hand-roll it against the
locked tokens.

The split, decided per-control rather than wholesale:

| Take from the library | Hand-roll |
|---|---|
| Dialog / focus trap, combobox, dropdown, tooltip, popover — anything where accessibility is hard to get right | **Row** (36px grid, zero dead zones) |
| Form primitives behind the frontmatter-as-form panel | **Switch** — binary *plus* the 4-state `skillOverrides` variant, which exists in no library (D1) |
| | **Chip** — scope · state · effect-status |
| | **Diff view** — the only place hues appear |

Rule of thumb: **reach for the library when the hard part is behaviour (focus, keyboard, ARIA);
hand-roll when the hard part is that our design is specific.** Restyle shadcn components through
the `@theme` tokens rather than forking them, so upstream updates stay mergeable.

### Not now

No monorepo tooling (single package, `app/server` + `app/web`). No Docker — this is a local-first
app that reads the user's home directory. No auth — localhost, single user. Agent SDK arrives
only with the deferred AI phases (`future-scope.md` FS-6).

---

## D7 — Audit is a product surface, not a chore list · 2026-07-20

**Decision.** The setup problems research found in the owner's live config become an **Audit**
surface in the app, not a to-do list for the owner. Ships as a first-class nav destination.

**Why.** Three real defects were found, all invisible from the CLI:
- 4 agent name collisions in `sample-workspace/.claude/agents/` (only one of each pair loads, chosen by
  filesystem read order — ccstack must report the ambiguity, never guess a winner)
- `defaultMode: "auto"` silently dropping the owner's `Bash(python:*)` / `Bash(node:*)` rules
- a stale `enabledPlugins` key pointing at a renamed marketplace

Fixing these by hand would waste the finding. Each is an *instance of a class* the app can
detect for anyone: duplicate identity, silently-inert config, dangling reference.

**Consequences.** Audit gets a nav row under System. Detectors are built as the read-path units
land — each read unit contributes its checks, rather than Audit being a separate late unit.
Every finding needs: what is wrong, evidence, which scope, and (where one exists) a fix action
routed through the normal dry-run diff. Findings ccstack cannot safely auto-fix say so.

**Not in the first build:** the fix *actions* (FS-2). Detection first, remediation after the
materializer.

---

## D6 — Git stacking as the delivery workflow · 2026-07-20

**Decision.** Work ships as a **stack of dependent PRs** — one PR per unit, each branching off
the previous rather than off `main`. Feature sets land as a reviewed stack.

**Why.** The plan is already a dependency chain (foundation → read paths → write paths), and the
operating manual requires serial integration each gated by its own acceptance check. Stacking
matches that shape: a unit gets reviewed and merged in order without waiting for the whole
feature set, and a broken unit does not block review of the ones beneath it.

**Consequences.**
- Branch per unit (`feat/f1-scaffold`, `feat/f2-config-root`, …), each based on its predecessor.
- **Never commit to `main`** (operating manual). Restack on merge rather than merging `main` down.
- The fan-out units in §2 of the plan are independent of each other, so they stack in parallel
  off the foundation tip rather than in a single line.
- Keep PRs unit-sized so a stack stays reviewable; each PR body carries its acceptance command.

---

## D5 — Configurable config root (`--claude-dir`) · 2026-07-20

**Decision.** ccstack never hardcodes `~/.claude`. The config root is a first-class,
user-supplied parameter, resolved once at startup and threaded through every path in the app.

**Resolution order** (first hit wins):
1. `--claude-dir <path>` CLI flag
2. `CCSTACK_CLAUDE_DIR` env var
3. `CLAUDE_CONFIG_DIR` env var — *the same lever Claude Code itself honours*
4. `~/.claude` (default)

**Why this is right, beyond convenience:**
- **It matches reality.** Claude Code resolves its own user config through a single choke
  point — `process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")` — verified in the
  2.1.215 binary. Honouring the same variable means ccstack scopes to whatever config root
  the user's Claude Code is actually using, instead of guessing.
- **It makes the app testable end-to-end.** Golden-fixture tests are *mandatory* (there is no
  CLI oracle for merged settings — `formats/README.md` §1.9), and this is what lets the whole
  app run against a fixture tree instead of the developer's live setup. The merge-semantics
  research already proved the technique works: a full sandbox at
  `merge-lab/cfg` with a real `claude` binary, zero mutations to the live config.
- **It removes the biggest safety hazard in development.** Every "oops I toggled my real
  skills while testing" class of bug becomes structurally impossible.
- **It supports non-standard layouts** — users with a relocated or symlinked `.claude`, or
  multiple roots per machine/client, integrate without special-casing.

**Consequences for the build:**
- The scanner takes a `ConfigRoot` value object; **no module may call `homedir()` directly.**
  A lint rule should enforce this — it is the single easiest way for the hazard to creep back.
- Project scope stays independent of this: project `.claude/` dirs resolve from cwd, not from
  the config root. The two axes are separate (see D6's note on ancestor scopes).
- The scope selector displays the active root when it is not the default, so the user always
  knows which setup they are editing. Editing a non-default root must never look identical to
  editing the real one.
- **Auth caveat, verified:** the macOS Keychain service name is *derived from*
  `CLAUDE_CONFIG_DIR`. Any ccstack feature that shells out to `claude` with a modified config
  dir silently loses auth unless it also sets `CLAUDE_SECURESTORAGE_CONFIG_DIR=""`. This bit
  the research agent; it must not bite the build.

---

## D4 — Hooks effect-status says "live", not "new session" · 2026-07-20

**Decision.** Effect-status copy for hooks in settings files reads **applies live**.

**Why.** Hooks in settings files live-reload in 2.1.215 — they do *not* require a new session.
Verified against the binary and corroborated empirically (`ConfigChange` fired on mid-session
edits). `spec.md` §4's control-mechanics table and `cc-surface-facts.md` §8 are both wrong.

**Consequences.** Only *plugin* `hooks/hooks.json` still needs a reload or new session; the UI
must distinguish the two cases rather than showing one pessimistic label. Amends `spec.md` §4.

---

## D3 — ccstack never writes `~/.claude.json` · 2026-07-20

**Decision.** `~/.claude.json` is **read-only** to ccstack, and is **excluded from any backup
or export**, including the spec's pre-adoption backup commit.

**Why.** 206KB, 96 top-level keys, `migrationVersion: 13`. It mixes the handful of config keys
ccstack needs with `oauthAccount` (credentials), `userID`/`machineID`, and
`lastSessionFirstPrompt` — **verbatim prompt text**. It is rewritten constantly by any live
session, so read-modify-write races destroy CLI-written fields. Backing it up would commit
credentials and prompt content to git, violating the owner's global hard rule on secrets.

**Consequences.** Amends `spec.md` §5, whose "automatic backup commit of current live state"
rule must carve this file out. Every mutation routes elsewhere (`formats/mcp.md` §6):
project `.mcp.json` written directly; `enabledMcpjsonServers`/`disabledMcpjsonServers` written
into ccstack-owned settings files; `claude mcp add|remove` shelled out for user/local servers.

---

## D2 — Nested ancestor scopes deferred · 2026-07-20

**Decision.** The first build assumes a two-level scope model (config root + project). Walking
the full ancestor chain from cwd upward is **deferred** — see `future-scope.md` FS-1.

**Why.** Nested scopes are real on this machine (`~/code/projects/.claude/settings.local.json`
sits above ~50 repos; `sample-monorepo` has nested `.mcp.json` and a nested project). But
supporting them expands the scanner, the fixture matrix, and the scope-selector UI at the same
time as the foundation is being laid. Ship the common case first.

**Consequences.** The `ConfigRoot`/scope resolver must be written so the scope list is a
**sequence**, not a pair — even though the first build only ever puts two entries in it.
Retrofitting a pair into a chain later is the expensive version of this change. When an
un-modelled ancestor scope is detected, the app must say so rather than silently show a wrong
effective value.

---

## D1 — Skill toggle: binary switch + state icons · 2026-07-21

**Decision.** `space` stays a **binary** on↔off toggle. The two intermediate `skillOverrides`
states (`name-only`, `user-invocable-only`) render as **enabled** because the skill remains
available somewhere. Their precise visibility is communicated by distinct state-column icons
and popovers, and they are reachable only from the row menu (`⋯`) or the detail panel.

**Why.** `skillOverrides` has four states, but the locked design specifies a binary
space-toggle and the "no ambiguity on high-frequency keyboard actions" rule. Cycling four
states would make the most common action — turn it off — take up to three presses. The
intermediates are context-budget tuning: rare, deliberate edits that belong behind a menu.

**Visual.** The switch has exactly two positions: enabled (knob right) and disabled (knob left).
The state column uses the tag icon for `name-only` and the person icon for
`user-invocable-only`; activating either icon opens the full visibility and provenance popover.
No new colour token or accent hue is introduced.

**Consequences.** Amends `design-guidelines.md` (which describes only a binary switch). Plugin
skills are **not** reachable by `skillOverrides`: their row still appears without a switch, and
its plugin-managed state icon explains why, because hiding it would be the dishonesty the spec
forbids.

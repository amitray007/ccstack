# Future scope

> Everything deliberately **not** in the first build, with the reason and the trigger that
> should pull it forward. Ordered by tier: tier 1 items are next in line, tier 3 may never
> happen. Each item names what must exist before it can start, so nothing gets built out of
> order.
>
> Rule for this file: an item lands here **only** with a reason and a trigger. "Someday maybe"
> without either is noise — delete it instead.

---

## How to read the tiers

| Tier | Meaning |
|---|---|
| **T1 — next** | Deferred only for sequencing. Expected to land shortly after the first build. |
| **T2 — later** | Genuinely wanted, but blocked on something (proof, usage, an upstream capability). |
| **T3 — speculative** | Might never be right. Recorded so it stops being re-litigated. |
| **BLOCKED** | Wanted, but impossible today — upstream limitation. Revisit on a CC release. |

## Completion-audit update — 2026-07-23

The original "first build" prerequisites now exist. FS-1 and FS-2 are implementation-ready, and
FS-12's destination-page trigger is met. FS-13 remains sequenced behind FS-12. The completion
review also identified four concrete gaps that were not explicit in the original file:

- FS-14: workflow authoring;
- FS-15: agent lifecycle;
- FS-16: agent-memory viewing;
- FS-17: a safety-specific sandbox editor.

---

## T1 — Next in line

### FS-1 · Nested ancestor scopes
**Deferred by** D2. **Blocked on** the scanner + effective-config engine shipping.

The first build models two scopes (config root + project). Reality has more: a
`.claude/settings.local.json` can sit above many repos (`~/code/projects/` does, above ~50),
and projects nest inside projects (`scaleup-studio/website`). Effective config must eventually
walk the ancestor chain from cwd upward.

**Trigger to pull forward:** the first time a computed effective value is wrong because of an
ancestor scope — or immediately, if the owner works primarily in a nested layout.
**Prerequisite already handled:** the scope list is a sequence from day one (D2), so this is an
extension, not a rewrite.

### FS-2 · Orphan + collision remediation actions
**Deferred by** scope, not doubt. **Blocked on** read paths + the detection they depend on.

Detection ships in the first build (it is a named acceptance check). The *fix* actions —
"remove stale `enabledPlugins` key", "rename colliding agent" — are mutations, so they follow
the materializer and its dry-run diff.

**Live examples already found:** an orphan key `frontend-design@claude-code-plugins` pointing
at a renamed marketplace, and four agent name collisions in `wok/.claude/agents/`.
**Trigger:** the materializer landing.

### FS-3 · `skills-disabled/` move, as an explicit escape hatch
**Superseded** as the primary mechanism by `skillOverrides` (D1), not deleted.

`skillOverrides: "off"` still leaves the skill occupying a name slot in the listing. Moving the
directory is the only way to reclaim that budget entirely.

**Trigger:** a user hitting the skill-listing budget.
**Must ship with it:** the risks documented in `formats/skills.md` §9.2 — non-atomic move,
breaks absolute-path references (gstack's own preamble references
`~/.claude/skills/gstack/bin/…`), symlinked skills silently re-enable on reinstall, and the
move is invisible to `/skills`. Label it destructive and make it reversible in one click.

### FS-12 · Plugin component inventory and drill-through
**Implementation-ready.** Every destination surface now has a stable read page; selection-aware
cross-surface routing is the remaining prerequisite to design and build.

The Plugins detail panel currently reports component counts. Once the Skills, Commands, Agents,
Hooks, MCP, LSP, Monitors, Channels, Themes, and Output styles pages exist, expand those counts
into the plugin's exact contributed components. Each component should open its owning page with
the current user/project scope preserved and that component selected. The destination surface
owns viewing, editing, and controls; Plugins remains the ownership and dependency overview rather
than duplicating every management UI inline.

**Trigger to pull forward:** all component destination pages needed by an installed plugin have
stable routes and selection state.
**Acceptance:** every non-zero component count can be expanded, every listed component resolves
to the correct scoped destination, and unavailable component types remain clearly identified
rather than linking to an empty placeholder.

### FS-13 · Editable copies for plugin-managed skills and commands
**Deferred by sequencing, not intent. Blocked on** a complete ownership/adoption model and the
plugin component drill-through in FS-12.

Every file-backed skill and command should be editable from its owning surface, including content
that currently comes from an installed plugin. ccstack must not edit the marketplace cache in
place: plugin update/reinstall can replace those bytes, and a cache mutation makes the UI claim
ownership it does not have. The first edit should instead create an explicit ccstack-owned copy or
overlay in the selected Global/Project scope, show the exact source-to-copy diff, and preserve a
link to the original plugin component so drift and upstream updates remain visible.

The editor should then behave exactly like an ordinary skill/command editor: byte-faithful text,
dry-run before apply, conflict detection, wrap controls, and a clear ownership label. The UI must
offer explicit **Reset to plugin version** and **Review upstream changes** actions; it must never
silently overwrite the managed copy during a plugin update. Inline plugin commands with no backing
file need a source view plus a materialization flow that preserves their invocation identity; they
are part of this scope, not a permanent read-only exception.

**Trigger to pull forward:** Skills and Commands both have stable editor routes and FS-12 can
resolve a component back to its exact plugin owner.
**Acceptance:** editing any plugin skill or command—including manifest-inline commands—creates a
reviewed, reversible owned copy; the marketplace cache remains byte-identical; later plugin updates
produce a visible three-way decision (keep copy, accept upstream, or merge); removing the copy
restores the plugin version without uninstalling the plugin.

### FS-14 · Workflow authoring
**Deferred because** the first workflow screen deliberately treated executable JavaScript as
read-only while parser and nested-load behavior were being proven.

The inventory, Acorn metadata parser, 512 KiB guard, syntax highlighting, and reviewed-file
infrastructure now exist. Add create/edit/delete for Global and Project workflow files. Plugin
workflows and runtime session copies remain immutable.

**Trigger:** the otherwise-complete configuration surface needing the same management pattern as
other file-backed objects.
**Acceptance:** create/edit/delete uses a reviewed diff, rejects unsafe paths and oversize source,
re-parses the proposed file before apply, and never executes the workflow.

### FS-15 · Agent create and delete
**Deferred because** the Agents page first prioritized collision-safe inventory, deny-state
controls, and editing.

Add create/delete (and rename only if references can be checked) for user/project agent files.
Plugin agents remain whole-plugin owned.

**Trigger:** parity with Skills and Commands.
**Acceptance:** frontmatter is validated before apply; duplicate invocation names block creation;
delete is reviewed and cannot target outside the selected agents directory.

### FS-16 · Agent-memory viewer
**Deferred because** it is Claude-owned runtime state and therefore required a no-write design.

Discover `.claude/agent-memory/<agent>/` at Global and Project scope, show the associated agent,
file sizes, and Markdown content, and expose no mutation control.

**Trigger:** completing the Memory surface's runtime inventory.
**Acceptance:** the core type is `RuntimeClaudeWritten`; no write API can accept it; missing agent
definitions and oversized memory are diagnostic states, not errors.

### FS-17 · Guided sandbox safety editor
**Deferred because** the generic Settings editor can already write the `sandbox` object, but does
not explain its cross-effects safely enough.

Build a focused view for effective sandbox configuration, resolved filesystem paths,
permission-derived widening, credential coverage, dependency readiness, and the unsandboxed escape
hatch. Continue to use reviewed minimal JSON mutations.

**Trigger:** security-sensitive configuration being editable through a raw JSON textarea.
**Acceptance:** the screen never claims secret protection by default, never writes managed policy,
and clearly distinguishes permissions from the Bash subprocess sandbox.

---

## T2 — Later

### FS-4 · Analytics
**Deferred by** the spec (priority 5). **Cheaper than assumed** — see below.

`~/.claude.json` already carries `skillUsage` (117 entries: `usageCount` + `lastUsedAt`),
`pluginUsage` (29), and `agentLastUsed`. Basic "what do I actually use" needs **no transcript
mining at all** — it is a read of a file ccstack already reads.

**Do first (cheap):** surface the existing counters. **Only then** consider transcript mining.
**Caveat:** the `skillUsage` keyspace mixes bare (`brainstorming`) and namespaced
(`superpowers:brainstorming`) ids, so skill identity must be reconciled — which the scanner
must do anyway.
**Trigger:** read paths proven and the owner asking "what am I not using?"
**Do not:** over-build the SQLite index for a problem mostly already solved.

### FS-5 · Transcript mining
**Blocked on** FS-4's cheap path proving insufficient.

Layout and record schema are already mapped (`formats/transcripts.md`). Two traps recorded
there: the path encoding is **lossy** (never invert a directory name — read `cwd` from a
record), and in git worktrees the directory encodes the *worktree* path while `cwd` holds the
*git root*, so grouping must key on `cwd` or one repo scatters across directories. Relevant
given the owner's worktree-heavy workflow.
**Hard constraint:** these are runtime dirs — ccstack **never writes** them, and never
persists message content into its cache.

### FS-6 · AI curation (Agent SDK)
**Deferred by** the spec (priority 6). **Blocked on** FS-4/FS-5 — proposals need usage data to
be worth anything.
**Invariant:** outputs are proposals requiring explicit approval. Never auto-applied.

### FS-7 · Light theme
Tokens are defined in `design-guidelines.md`; only dark is validated.
**Trigger:** dark ships and someone asks.

### FS-8 · Multi-machine sync of the truth repo
It is a git repo, so this is a process question, not a build blocker.
**Trigger:** a second machine.
**Watch:** `~/.claude.json` is excluded from backup/export (D3) — anything sync-shaped must
respect that carve-out, or it becomes a credential-sync feature by accident.

---

## T3 — Speculative

### FS-11 · Pierre packages — viewer and file tree
**Not adopted now, but both are real, Apache-2.0, and fit surfaces we will build.**

- **`@pierre/diffs`** (1.2.12) renders diffs AND arbitrary files via Shiki, with split/stacked
  layouts, collapsible hunks, line annotations and custom headers. It is a **read-only viewer** —
  no `editable`/`onChange` in its types — so it cannot be the editor. But the spec's central
  object is the **desired-vs-live diff (the "Errata" screen)**, and W1 already produces `Diff`
  objects with before/after text. This is close to purpose-built for that.
  **Trigger:** the materializer / Errata screen.
- **`@pierre/trees`** (1.0.0-beta.5) is a virtualized file-tree renderer with keyboard nav,
  WCAG 2.1 ARIA, git status indicators and Shiki theming via CSS custom properties.
  **Trigger:** a truth-repo file browser or a scope browser.
  **Caveat:** beta, and it pulls Preact alongside React — a real bundle consideration.

For now we took Pierre's **look without the dependency** (D11): metrics lifted from its
stylesheet, chrome rebuilt over our tokens.

### FS-9 · Command-palette action surface
⌘K exists in the design; *which* actions it exposes is deliberately undesigned until there are
enough actions for the answer to be obvious.

### FS-10 · Writing `~/.claude.json` directly
**Currently forbidden** (D3). Recorded only so the reasoning is not relitigated: credentials +
verbatim prompt text + concurrent CLI rewrites. If it ever becomes unavoidable, the required
conditions are enumerated in `formats/mcp.md` §6 — all of them, not a subset.
**Trigger:** an upstream split of config from runtime state. Not before.

---

## BLOCKED — upstream limitations

| Item | Blocker | Revisit when |
|---|---|---|
| **Per-skill toggle for plugin skills** | `skillOverrides` does not reach into plugins. Only levers: disable the whole plugin, or "adopt into truth repo". | A CC release adds plugin-skill granularity |
| **Predicting which colliding agent wins** | Chosen by filesystem read order; undefined. ccstack must report the ambiguity, never guess. | CC defines a precedence rule |
| **Live hook reload for plugin hooks** | Settings hooks live-reload (D4); plugin `hooks/hooks.json` does not. | A CC release adds it |

---

## Explicitly out of scope — not deferred, rejected

- **Live-session awareness dashboards.** Named in `spec.md` §1 as out. ccstack is a control
  surface over config, not a session monitor.
- **Anything that bypasses Claude Code's own primitives.** The app is a frontend over them;
  bypassing must never break anything.

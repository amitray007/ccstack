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
FS-12 is complete. FS-13 is now unblocked. The completion review also identified four concrete
gaps that were not explicit in the original file. Workflow authoring (FS-14) was completed on
2026-07-23. Agent create/delete (FS-15), agent-memory viewing (FS-16), and the guided sandbox
safety editor (FS-17) were completed on 2026-07-24.

---

## T1 — Next in line

### FS-1 · Nested ancestor scopes
**Superseded 2026-07-24 by later runtime research.** Current Claude Code does not merge
`.claude/settings.json` from parent directories: project settings load only from the starting
cwd, while `settings.local.json` moved to the de-worktreed Git root in 2.1.211. Walking ancestors
inside the generic settings engine would therefore invent a precedence chain Claude does not use.

Surfaces that genuinely search ancestors keep that behavior in their own readers: Commands,
Output styles, and human-authored Memory instructions. Directory-specific effective Memory
assembly remains tracked separately rather than broadening `SourcedSettings` with false tiers.
Stale pre-2.1.211 subdirectory local-settings copies are drift findings, not active ancestors.

### FS-2 · Orphan + collision remediation actions
**Completed 2026-07-24.** Stale `enabledPlugins` opinions are already represented as orphan plugin
rows and can remove the exact selected-scope key through the inherited-state reviewed diff.
Agents now expose a dedicated reviewed rename action, including duplicate-name cases.

Agent rename changes only the authoritative frontmatter identity, validates collisions again at
apply time, and leaves the filename byte-stable. Known permission-rule and Claude-owned memory
references are reported; hooks, commands, CLI flags, and prose are explicitly not guessed or
rewritten. The same conflict-safe diff path used by ordinary agent edits prevents a stale review
from applying.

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
**Completed 2026-07-24.** The Plugins detail panel now expands exact, install-specific components
from the same readers that own their destination identities. Skills, Commands, Agents, Hooks, MCP,
LSP, Monitors, and Channels open with the active user/project scope preserved and the component
selected. Project drill-through admits only the requested plugin alongside project-owned rows.

Plugin themes and output styles remain visible but explicitly unavailable when their destination
reader cannot represent plugin-owned files; they never link to an empty placeholder. Component
keys include the exact install identity, and contained paths are checked lexically and through
realpaths so a plugin cannot make an outside file appear owned through a symlink.

### FS-13 · Editable copies for plugin-managed skills and commands
**Completed 2026-07-24.** File-backed plugin skills and commands can now be adopted from their
owning editor or the Plugins component inventory. Manifest-inline commands are materialized into
scope-native Markdown while preserving their declaration metadata and invocation identity.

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

Adoption, reset, and removal are fingerprinted reviewed operations. Skills copy their complete
resource tree and executable modes; commands retain nested colon identity. ccstack stores a private
upstream baseline under `.ccstack/plugin-owned-copies`, reports clean/local/upstream/diverged and
missing states, and never mutates marketplace-cache bytes. An owned file opens through the ordinary
Skills or Commands editor; reset and removal remain explicit rather than following plugin updates
silently.

### FS-15 · Agent create and delete
**Completed 2026-07-24.** User/project agents now have reviewed create and delete flows. Creation
validates required frontmatter, blocks duplicate invocation identities at preview and apply time,
and derives a safe flat filename. Delete is limited server-side to a discovered non-plugin,
non-symlink file within the active agents directory.

Rename remains deferred under FS-2 because agent names can be referenced by permission rules,
hooks, CLI flags, and runtime memory directories. Plugin agents remain whole-plugin owned.

### FS-16 · Agent-memory viewer
**Completed 2026-07-24.** The Memory surface now discovers user, project-shared, and project-local
agent-memory directories, including sibling files and configured-but-empty agents. It associates
directories with discovered agents, reports orphan, ambiguous, scope-mismatch, and ccstack preview
limit diagnostics, and renders model-authored Markdown inertly.

The implementation has a separate read-only API. Every discovered file is typed
`RuntimeClaudeWritten`; no preview/apply/delete route exists, symlinks are not followed, and large
files return bounded display content without changing the source.

### FS-17 · Guided sandbox safety editor
**Completed 2026-07-24.** Settings now starts with an effective Bash-sandbox safety summary and a
scope-specific guided editor. It distinguishes the Bash subprocess boundary from Read/Edit/Write
permissions, resolves every guided filesystem path using sandbox-specific source rules, attributes
active Edit/Read/WebFetch rules that feed the boundary, and identifies excluded commands,
unsandboxed retries, credential gaps, and weaker-isolation options.

The editor keeps an exact Advanced JSON mode, preserves redacted unknown values server-side, and
supports reviewed Global, Project, and Local mutations without writing managed policy. Common
credential deny declarations are additive. A separate reviewed action adds
`Bash(dangerouslyDisableSandbox:true)` to the selected scope's Ask rules. The UI says explicitly
that ccstack does not probe or verify the resulting runtime boundary.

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

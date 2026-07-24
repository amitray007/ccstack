# Memory

> The CLAUDE.md instruction stack Claude reads at launch, plus the auto-memory Claude writes itself
> · **two tiers** — CLAUDE.md is **Editable config**, auto memory is **Runtime (Claude writes)** ·
> **new session** (mostly)

## What it is

"Memory" is three independent systems with two ownership models:

1. **CLAUDE.md** — human-authored instruction files (`CLAUDE.md`, `CLAUDE.local.md`,
   `.claude/rules/*.md`), concatenated into context at launch. **The user writes these; ccstack owns
   the write path.** This is the least hazardous editable surface in ccstack — plain Markdown, no
   JSON state, no secrets by design.
2. **Auto memory** — `~/.claude/projects/<enc>/memory/`, which **Claude Code writes during a live
   session**. `MEMORY.md` is an index loaded into every session; topic files load on demand.
   **Claude owns these; ccstack displays and never authors them** (Runtime tier).
3. **Per-agent memory** — `agent-memory/<agent>/` and project-local
   `agent-memory-local/<agent>/`, written by Claude for subagents that opt into a `memory:` scope.
   ccstack inventories every file, associates it with agent definitions, and exposes no mutation
   route.

The single most valuable thing memory hands ccstack is an **effective-memory preview**: nothing in
the CLI shows the assembled instruction stack *before* a session starts (`/context` shows it only
after), so a provenance-tagged, ordered, byte-counted preview is a genuine gap the product fills.

## Where it lives

Load order is broadest → most specific; files are **concatenated, never overridden** (later content
tends to win attention). The full stack for a directory:

| # | Scope | Path | Loaded |
|---|---|---|---|
| 1 | Managed policy | `/Library/Application Support/ClaudeCode/CLAUDE.md` (macOS) / `/etc/claude-code/CLAUDE.md` (Linux) | at launch |
| 1b | Managed inline | `claudeMd` string key inside `managed-settings.json` | at launch |
| 2 | User rules | `~/.claude/rules/**/*.md` | at launch (unless `paths:`) |
| 3 | User | `~/.claude/CLAUDE.md` | at launch — **9,222 bytes on this machine** |
| 4 | Project (ancestors → cwd) | each `CLAUDE.md` from filesystem root down to cwd | at launch, root-first |
| 5 | Project alt | `./.claude/CLAUDE.md` | at launch |
| 6 | Project rules | `./.claude/rules/**/*.md` (recursive) | at launch unless `paths:` |
| 7 | Local | `./CLAUDE.local.md` | at launch, after `CLAUDE.md` at the same level |
| 8 | Auto memory | `~/.claude/projects/<enc>/memory/MEMORY.md` | at launch, first 200 lines / 25KB |
| 9 | Subdirectory | `CLAUDE.md`/`CLAUDE.local.md` **below** cwd | **on demand**, when Claude reads a file there |

On this machine, 16 of 40 projects carry memory files and **21 auto-memory directories exist**.
`AGENTS.md` is **NOT read by Claude Code** — four projects here have one; `homebrew-tap` has an
`AGENTS.md` and no `CLAUDE.md`, so it loads nothing. The supported bridge is a `CLAUDE.md` containing
`@AGENTS.md`, or a symlink — a common misconfiguration ccstack can detect and offer to wire up.

## Configuration

### `@import`

Syntax `@path/to/file` anywhere in a CLAUDE.md body:

| Rule | Detail |
|---|---|
| Resolution base | relative to **the file containing the import**, not cwd; absolute and `~/` also allowed |
| Max depth | **4 hops** of recursive import |
| Code spans skipped | fenced blocks and inline code are skipped — `` `@README` `` is literal, `@README` imports |
| Timing | expanded **at launch** into context; splitting a file into imports organizes but does **not** reduce context cost |
| External-import gate | first time a project imports outside itself, a dialog lists them; **decline once and imports stay disabled permanently — the dialog never reappears** |

The external-import gate is recorded in `~/.claude.json` → `projects[p]` as
`hasClaudeMdExternalIncludesApproved` / `hasClaudeMdExternalIncludesWarningShown` (both `false` on
all sampled entries). A project with external imports and `…Approved: false` is **silently not
loading them**, with no in-CLI path to fix it after a decline — a state ccstack must surface.

### `.claude/rules/*.md` frontmatter

Discovered **recursively** under `.claude/rules/`. The only documented frontmatter field:

```markdown
---
paths:
  - "src/api/**/*.ts"
---
# API Development Rules
```

| Field | Effect |
|---|---|
| `paths` (string[] of globs) | rule loads **on demand**, only when Claude reads a matching file |
| *(absent)* | rule loads **unconditionally at launch**, same priority as `.claude/CLAUDE.md` |

Glob semantics support `**`, brace expansion (`{ts,tsx}`), and symlinked paths (v2.1.198+).
**Bracket-expression gotcha:** an unescaped `[` (e.g. `photos [2024/**`) matches nothing — escape as
`\[`; before v2.1.207 one invalid pattern broke the Read tool for *every* file the rule evaluated.
No other frontmatter field is documented — **ccstack must preserve unknown frontmatter untouched**.
This surface has **no local corpus** (no `.claude/rules/` exists anywhere on this machine) — it needs
synthetic fixtures.

### Auto-memory controls

| Control | Value |
|---|---|
| `autoMemoryEnabled` | settings bool, default **true** |
| `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` | env kill switch |
| `autoMemoryDirectory` | settings string, absolute or `~/`-prefixed; **trust-gated at project scope** |
| `/memory` | in-session: lists locations, toggles auto memory, opens the folder |
| `/context` | shows what **actually** loaded this session |

### `claudeMdExcludes` (v2.1.211+)

Array of globs matched against **absolute file paths**, configurable at any layer, **arrays merge
across layers**. Managed-policy CLAUDE.md **cannot** be excluded. Intended for monorepos where other
teams' ancestor CLAUDE.md files get picked up. ccstack's effective-memory preview **must** apply
these or it will disagree with `/context` exactly where the preview matters most.

## How the data is structured and exposed

### On-disk — a real auto-memory directory

`/Users/example/.claude/projects/-Users-example-code-projects-sample-app/memory/` (filenames only —
contents private):

```
MEMORY.md                              1074 B   # index — loaded into EVERY session
feedback_build_after_each_change.md    1299 B   # topic file — loaded ON DEMAND only
feedback_staging_branch_workflow.md    1180 B
project_menu_bar_layout_feature.md     3807 B
project_panel_architecture.md          2049 B
```

Two emergent naming conventions (`feedback_*` = corrections Claude was given, `project_*` =
architecture notes) — not a documented schema, so ccstack must not depend on them, but grouping by
prefix is a cheap honest win. `<enc>` is derived from the **git repository root**, so all worktrees
and subdirectories of one repo share a single memory directory (`transcripts.md` §1).

### How ccstack's type model represents it — `app/server/src/core/surface.ts`

Memory is the surface where the tier split is enforced **in the type system**, not the UI. The two
auto-memory-adjacent kinds are pinned to the runtime tier:

```ts
export type SurfaceKind = /* … */ | "agent-memory" | "auto-memory" | /* … */;

export const SURFACE_TIER: Record<SurfaceKind, SurfaceTier> = {
  /* … */
  "agent-memory": "RuntimeClaudeWritten",   // Claude writes; ccstack displays, never writes
  "auto-memory":  "RuntimeClaudeWritten",
  /* … */
};
```

`writeSurfaceFile<Tier extends WritableTier>` — where `WritableTier = Extract<SurfaceTier,
"EditableConfig">` — **cannot be called** with a `Surface<"RuntimeClaudeWritten">`: TypeScript
rejects it at compile time (R2). A caller holding an auto-memory surface *cannot* accidentally write
it; the guarantee is structural, not a runtime check. CLAUDE.md files, by contrast, are ordinary
`EditableConfig` surfaces and flow through the normal write path.

`claudeMdExcludes` merges through `effective-config.ts` — it is in `ARRAY_CONCAT_DEDUPE_KEYS`, so
`classifyKey` gives it `"array-concat-dedupe"` and the preview applies the merged pattern list.

### HTTP surface — `app/server/src/index.ts`

`GET /api/memory` and the content route expose the scoped instruction/auto-memory inventory and
file bodies. `GET /api/agent-memory` and its content route expose bounded per-agent runtime
memory separately, so it cannot enter an editable operation by accident. Mutation
preview/apply routes create, edit, remove, or exclude human-authored instruction files and change
auto-memory enablement. Runtime-owned auto memory has no content write route.

### The complete effective stack for a directory `D`

The Memory screen inventories global/project instructions, recursive rules, nested instructions,
and auto memory. Its directory-specific effective preview:

1. Resolve the git root of `D` (needed for the repo-keyed auto-memory directory).
2. Collect in order: managed → `~/.claude/rules/**` → `~/.claude/CLAUDE.md` → for each ancestor from
   root down to `D`: `CLAUDE.md` then `CLAUDE.local.md` → the selected Git root's
   `.claude/CLAUDE.md` and `.claude/rules/**` → auto-memory `MEMORY.md`.
3. Partition rules into unconditional (no `paths`) and on-demand (`paths` present) — render the
   on-demand group separately; it is **not** part of startup context.
4. Use the shipped depth-first `@import` resolver (max 4 hops, skipping code spans/blocks, with
   realpath cycle detection). If external imports exist and `…Approved` is false, mark them
   **not loaded** and explains why. The per-file preview remains source-oriented; this assembled
   view is approval-aware.
5. Apply `claudeMdExcludes` (merged across all layers) against absolute paths.
6. Strip block-level HTML comments for the *preview*; keep them in the *editor*.
7. Truncate `MEMORY.md` at 200 lines / 25KB (measured after stripping frontmatter + block comments)
   and render the cut line.

## How ccstack handles it

- **Tier — split.** CLAUDE.md / `CLAUDE.local.md` / `.claude/rules/*.md` are **Editable config**;
  auto memory and agent memory are **Runtime (Claude writes)** and are display-only, enforced by
  `SURFACE_TIER` above.
- **Effect timing:** mostly **new session.** Root/ancestor `CLAUDE.md` and `CLAUDE.local.md`,
  unconditional rules, `MEMORY.md`, `claudeMdExcludes`, and `autoMemoryEnabled` all take effect on a
  new session. Subdirectory `CLAUDE.md` and `paths:`-scoped rules load **on demand**, next matching
  file read. One useful asymmetry: **project-root `CLAUDE.md` survives `/compact`** (re-read from
  disk and re-injected); nested CLAUDE.md files are not re-injected.
- **Reads:** compute the effective stack per the 7-step rule above — a provenance-tagged, ordered
  list of blocks with a running token/byte count.
- **Writes:** CLAUDE.md files are plain Markdown, git-tracked (except `CLAUDE.local.md` and auto
  memory), safe to write directly. **Two cautions:** (a) auto-memory files are Claude's — writing
  there races the running CLI, so edits must be explicit user actions, never automated, ideally
  refused while a session for that project is live; (b) `autoMemoryDirectory` at project scope is
  trust-gated — setting it in an untrusted workspace is a silent no-op.

## Honest constraints

- **`AGENTS.md` is silently ignored.** `homebrew-tap` loads nothing. Detect an `AGENTS.md` without a
  corresponding `@AGENTS.md` import and offer to wire it up.
- **The external-import decline is permanent and invisible.** After one decline the dialog never
  reappears; a project silently stops loading its external imports. Only ccstack can show this state
  and its remediation.
- **`MEMORY.md` load limit is a hard cut** — first 200 lines OR 25KB, whichever first; content past
  the threshold is silently dropped at load. The limit applies **only to `MEMORY.md`** (topic files
  never load at startup; CLAUDE.md files load in full regardless of length). This hands ccstack its
  single most useful memory-panel widget: a **MEMORY.md meter** (lines/200, bytes/25KB) with a visual
  cut line, computed after stripping frontmatter (v2.1.211+) and block comments.
- **`CLAUDE.local.md` is supported, not deprecated** — but it does not travel across git worktrees
  (use a home-directory import instead) and is skipped when `local` is excluded from
  `--setting-sources`.
- **Auto memory is machine-local, never synced**, and a subagent does not inherit the main
  conversation's auto memory (a `fork` does; a subagent with `memory: true` gets its own directory).
- **Unverified, doc-derived:** `@import` cycle handling (implement your own detection regardless);
  whether the 4-hop limit is per-root or global; whether both `./CLAUDE.md` and `./.claude/CLAUDE.md`
  load when both exist (`sample-monorepo` has both — checkable with `/context`). The rules/import
  engine has **no real local corpus** — build synthetic fixtures.

## Build status

**Built as an ownership-aware inventory and editor.** `/api/memory` and the Memory screen discover
global/project `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`, recursive rules, nested
instructions, and project auto-memory files. Human-authored Markdown supports rendered view,
syntax-highlighted editing, create/remove, and reviewed `claudeMdExcludes` toggles. Claude-owned
auto memory is explicitly display-only, including the 200-line / 25KB startup meter.

Human-authored files with `@import` references expose separate **Source** and **Resolved** views.
Resolution is depth-first with a four-hop limit, resolves relative paths at every containing file,
supports injected-home and absolute paths, preserves unresolved tokens, skips code fences/inline
code, and reports missing, unreadable, cyclic, and depth-limited imports. The editor always uses
the original source bytes. The Effective memory view separately applies the project's
external-import approval flags from `~/.claude.json` without exposing unrelated runtime state and
without ever writing that file.

The same screen now inventories Global user memory, Project shared memory, and Project Local
per-agent memory through a separate read-only API. It shows configured-empty, orphan, ambiguous,
and scope-mismatch states; bounds file previews at 512 KB; skips symlinks; and renders Markdown
without active links or image loading.

The Effective memory dialog collects managed file/inline memory, Global rules and CLAUDE.md,
root-to-directory CLAUDE files, project config/rules, and auto-memory in documented order. It
separates conditional rules, applies merged exclusions, strips frontmatter and block comments,
expands approved imports, leaves unapproved external imports visibly blocked, and enforces the
200-line / 25 KB auto-memory startup cut. Managed behavior and the ordering of both root
CLAUDE.md variants remain explicitly labeled documentation-derived where this machine cannot
verify them.

## Source

`docs/formats/memory.md` (§1 load order, §2 `@import`, §3 rules frontmatter, §5 auto memory + load
limits, §6 `claudeMdExcludes`, §8 the effective-stack resolver + effect timing). `transcripts.md` §1
(the `<enc>` encoding). Decision D3 (never write `~/.claude.json`, where the import-gate flags live).
Type model: `app/server/src/core/surface.ts` (`SURFACE_TIER` runtime-tier pinning for
`auto-memory`/`agent-memory`, the `writeSurfaceFile` compile-time R2 gate),
`app/server/src/core/effective-config.ts` (`claudeMdExcludes` array-concat-dedupe).

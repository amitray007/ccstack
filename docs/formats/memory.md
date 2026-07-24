# Format Reference — CLAUDE.md & Memory

> Validated 2026-07-20 against Claude Code **2.1.215** on this machine.
> Docs: <https://code.claude.com/docs/en/memory>
> Two independent systems share this page: **CLAUDE.md** (human-authored, you write it) and
> **auto memory** (Claude-authored, it writes it). They load together but live in different places
> and have different rules.

---

## 1. File inventory and load order

Load order is broadest → most specific. Files are **concatenated, never overridden** — a later
file does not replace an earlier one, it is simply read later (and, per the docs, later content
tends to win attention).

| # | Scope | Path | Loaded | Verified here |
|---|-------|------|--------|---------------|
| 1 | Managed policy | macOS `/Library/Application Support/ClaudeCode/CLAUDE.md` · Linux/WSL `/etc/claude-code/CLAUDE.md` · Windows `C:\Program Files\ClaudeCode\CLAUDE.md` | at launch | **absent** — dir does not exist |
| 1b | Managed inline | `claudeMd` string key inside `managed-settings.json` | at launch | absent |
| 2 | User rules | `~/.claude/rules/**/*.md` | at launch (unless `paths:`) | **absent** — no `~/.claude/rules` dir |
| 3 | User | `~/.claude/CLAUDE.md` | at launch | **yes** — 9,222 bytes |
| 4 | Project (ancestors → cwd) | each `CLAUDE.md` walking from filesystem root down to cwd | at launch, root-first | yes |
| 5 | Project alt | `./.claude/CLAUDE.md` | at launch | **yes** — `sample-monorepo` has *both* `CLAUDE.md` and `.claude/CLAUDE.md` |
| 6 | Project rules | `./.claude/rules/**/*.md` (recursive) | at launch unless `paths:` | **no `.claude/rules` dir exists in any project here** |
| 7 | Local | `./CLAUDE.local.md` | at launch, after `CLAUDE.md` at the same level | **yes** — `sample-cli/CLAUDE.local.md` |
| 8 | Auto memory | `~/.claude/projects/<enc>/memory/MEMORY.md` | at launch, first 200 lines / 25KB | **yes** — 21 memory dirs |
| 9 | Subdirectory | `CLAUDE.md` / `CLAUDE.local.md` **below** cwd | **on demand**, when Claude reads a file in that dir | yes |

Live inventory across `~/code/projects/*` (16 of 40 projects carry memory files):

```
sample-sdk   CLAUDE.md
glyph             CLAUDE.md
homebrew-tap                              AGENTS.md
sample-untracked          CLAUDE.md
sample-app           CLAUDE.md               AGENTS.md
parallax          CLAUDE.md
pare              CLAUDE.md
pm                CLAUDE.md
sample-monorepo    CLAUDE.md  .claude/CLAUDE.md
shopify-apps-scraper CLAUDE.md
sample-cli              CLAUDE.md  CLAUDE.local.md
stack             CLAUDE.md               AGENTS.md
sample-notes          CLAUDE.md
tracks            CLAUDE.md               AGENTS.md
transom           CLAUDE.md
sample-workspace               CLAUDE.md
```

Ordering details that matter for a preview feature:

- **Directory walk is root-down.** Running in `foo/bar/` loads `foo/CLAUDE.md` *before*
  `foo/bar/CLAUDE.md`. Instructions closest to cwd are read last.
- **Within one directory**, `CLAUDE.local.md` is appended *after* `CLAUDE.md`.
- **`.claude/rules/*.md` without `paths:` load with the same priority as `.claude/CLAUDE.md`.**
- **User rules load before project rules**, giving project rules higher priority.
- **`AGENTS.md` is NOT read by Claude Code.** Four projects here have one. The supported bridge is
  a `CLAUDE.md` containing `@AGENTS.md`, or a symlink. ccstack should detect an `AGENTS.md`
  without a corresponding import and offer to wire it up — a real, common misconfiguration
  (`homebrew-tap` here has `AGENTS.md` and **no** `CLAUDE.md`, so it loads nothing).
- **Block-level HTML comments are stripped** before injection. Comments inside code blocks are
  preserved. A ccstack "effective memory" preview must strip them to be accurate, while the file
  editor must show them.

`--add-dir` directories do **not** contribute CLAUDE.md unless
`CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`, which then pulls in `CLAUDE.md`,
`.claude/CLAUDE.md`, `.claude/rules/*.md`, and `CLAUDE.local.md` from that directory.

`--setting-sources` gates rules: excluding `project` skips project rules; excluding `local` skips
`CLAUDE.local.md`. (v2.1.211+ — before that, on-demand rules loaded even when `project` was
excluded.)

---

## 2. `@import` rules

Syntax: `@path/to/file` appearing anywhere in a CLAUDE.md body.

| Rule | Detail |
|------|--------|
| **Resolution base** | relative to **the file containing the import**, not the cwd. Absolute paths and `~/` also allowed |
| **Max depth** | **4 hops** of recursive import |
| **Code spans skipped** | parsing skips Markdown code spans *and* fenced code blocks. `` `@README` `` is literal text; `@README` outside backticks imports |
| **Timing** | imports are expanded **at launch** into context. Splitting a file into imports organizes but does **not** reduce context cost |
| **External-import gate** | the first time a project contains imports pointing outside the project, an approval dialog lists them. **Decline once and imports stay disabled permanently — the dialog never reappears** |
| **Cycles** | not documented for `@import`. (Cycle handling *is* documented for rules **symlinks**: "circular symlinks are detected and handled gracefully.") — see §7 |

The external-import gate is recorded in `~/.claude.json` → `projects[p]`:

| Key | Type | Live values |
|-----|------|-------------|
| `hasClaudeMdExternalIncludesApproved` | bool | present on all 58 entries |
| `hasClaudeMdExternalIncludesWarningShown` | bool | present on all 58 entries |

Both are `false` on the sampled entries. ccstack must surface this: a project with external
imports and `hasClaudeMdExternalIncludesApproved: false` is **silently not loading them**, and
because the dialog never re-shows after a decline, the user has no in-CLI path to fix it. Showing
this state — and its remediation — is a genuine gap ccstack fills.

Real import found on this machine (only one across all project CLAUDE.md files): `@state.md`.

The cross-worktree idiom from the docs, worth knowing since the owner uses worktrees heavily: a
gitignored `CLAUDE.local.md` exists only in the worktree that created it, so shared personal
instructions should be `@~/.claude/my-project-instructions.md` instead.

---

## 3. `.claude/rules/*.md`

Discovered **recursively** under `.claude/rules/`, so `rules/frontend/style.md` works. Symlinks
are supported and resolved (both directory and single-file links); circular symlinks are detected.

### Frontmatter reference

The only documented frontmatter field is `paths`:

```markdown
---
paths:
  - "src/api/**/*.ts"
---

# API Development Rules
- All API endpoints must include input validation
```

| Field | Type | Effect |
|-------|------|--------|
| `paths` | string[] of globs | rule loads **on demand**, only when Claude reads a matching file |
| *(absent)* | — | rule loads **unconditionally at launch**, same priority as `.claude/CLAUDE.md` |

No other frontmatter field is documented for rules. **Unverified** whether unknown keys are
ignored or error — ccstack's editor should preserve unknown frontmatter untouched.

### Glob semantics

| Pattern | Matches |
|---------|---------|
| `**/*.ts` | all TypeScript files, any directory |
| `src/**/*` | everything under `src/` |
| `*.md` | Markdown in the project root only |
| `src/components/*.tsx` | one directory, no recursion |
| `src/**/*.{ts,tsx}` | brace expansion is supported |

- Triggering is on **Claude reading a matching file**, not on every tool use.
- v2.1.198+: matching also works when the file is reached through a **symlinked path** to the
  project directory (symlinked checkouts).
- **Bracket-expression gotcha:** `[` starts a bracket expression. A pattern like
  `photos [2024/**` is invalid — it matches nothing, while the rule's *other* patterns keep
  working. Escape as `photos \[2024/**`. Before v2.1.207 one invalid pattern made the Read tool
  fail for **every** file the rule was evaluated against. ccstack should validate `paths` globs at
  edit time and flag unescaped `[`.

**Not exercised on this machine:** no `.claude/rules/` directory exists in any project here, and
no `~/.claude/rules/` either. Everything in this section is doc-derived, not observed.
ccstack's rules support will need a synthetic fixture.

---

## 4. `CLAUDE.local.md` — supported, not deprecated

The docs describe it in the current load-order table and give it a live purpose ("private
per-project preferences that shouldn't be checked into version control"). It is **not marked
deprecated**. `/init` with the personal option creates it and adds it to `.gitignore`.

Present here: `/Users/example/code/projects/sample-cli/CLAUDE.local.md`.

Caveats ccstack should surface: it does not travel across git worktrees (use a home-directory
import instead), and it is skipped when `local` is excluded from `--setting-sources`.

---

## 5. Auto memory

### Storage

`~/.claude/projects/<encoded-project-path>/memory/` — same encoded directory as transcripts; see
`transcripts.md` §1 for the exact encoding rule.

Critically, `<project>` is derived from the **git repository root**, so all worktrees and
subdirectories of one repo share a single memory directory. Outside a git repo, the project root
is used. (This is why the encoded dir for a worktree session is *not* the worktree path — see
`transcripts.md` §1.)

Overridable with `autoMemoryDirectory` in settings (any scope: user, project, local, policy,
`--settings`). Value must be absolute or start with `~/`. **When set in a project's
`.claude/settings.json` or `.claude/settings.local.json` it is honored only after the workspace
trust dialog is accepted** — the same gate as hooks. ccstack must treat this key as
trust-gated and say so in the UI.

### Layout

```
~/.claude/projects/<enc>/memory/
├── MEMORY.md          # index — loaded into EVERY session
├── debugging.md       # topic file — loaded ON DEMAND only
└── ...
```

Real example, `/Users/example/.claude/projects/-Users-example-code-projects-sample-app/memory/`
(filenames only — contents are private):

```
MEMORY.md                              1074 B
feedback_build_after_each_change.md    1299 B
feedback_staging_branch_workflow.md    1180 B
feedback_subagent_for_changes.md       1062 B
feedback_verify_ui_visually.md         1243 B
project_menu_bar_layout_feature.md     3807 B
project_panel_architecture.md          2049 B
```

Two naming conventions are visible in the wild — `feedback_*` (corrections Claude was given) and
`project_*` (architecture notes). These are emergent, not a documented schema; ccstack should not
depend on them, but grouping by prefix is a cheap, honest UI win.

**21 memory directories exist** across 50 project dirs on this machine.

### Load limits

- **First 200 lines OR first 25KB of `MEMORY.md`, whichever comes first.** Content past the
  threshold is silently dropped at load.
- The limit applies **only to `MEMORY.md`**. Topic files are never loaded at startup, and
  CLAUDE.md files load in full regardless of length.
- v2.1.210+: after Claude writes `MEMORY.md`, Claude Code measures it. Near a limit → a reminder
  to shorten. Over a limit → the write still succeeds but an **error** is returned telling Claude
  to rewrite the index, because everything past the limit is dropped on next load.
- v2.1.211+: the measurement strips YAML frontmatter and block-level HTML comments first, so those
  do not count. Before v2.1.211 the raw file was measured and frontmatter could trigger a false
  error.

**ccstack feature this hands you:** a MEMORY.md meter (lines/200, bytes/25KB) with a visual cut
line showing exactly what will not load. This is the single most useful thing to render in the
memory panel, and it is precisely computable — measure after stripping frontmatter and
block-level HTML comments.

### Controls

| Control | Value |
|---------|-------|
| `autoMemoryEnabled` | settings bool, default **true** |
| `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` | env var kill switch |
| `autoMemoryDirectory` | settings string, absolute or `~/`-prefixed, trust-gated at project scope |
| `/memory` | in-session: lists CLAUDE.md / CLAUDE.local.md / memory locations, toggles auto memory, opens the folder |
| `/context` | shows what **actually** loaded this session |

Neither `autoMemoryEnabled` nor `autoMemoryDirectory` is set in `~/.claude/settings.json` here, so
auto memory is on by default — consistent with the 21 memory dirs.

Scope notes: a subagent does **not** inherit the main conversation's auto memory (a `fork`
does, since it inherits the whole conversation). A subagent with `memory: true` in its frontmatter
gets its **own separate directory**. Auto memory is machine-local and never synced.

---

## 6. `claudeMdExcludes`

v2.1.211+. Array of glob patterns matched against **absolute file paths**.

```json
{
  "claudeMdExcludes": [
    "**/monorepo/CLAUDE.md",
    "/home/user/monorepo/other-team/.claude/rules/**"
  ]
}
```

- Configurable at **any** settings layer: user, project, local, managed policy.
- **Arrays merge across layers** (consistent with settings array semantics generally).
- **Managed policy CLAUDE.md cannot be excluded** — that is the whole point of the managed tier.
- Intended use is monorepos where ancestor CLAUDE.md files from other teams get picked up. The
  docs recommend putting it in `.claude/settings.local.json` to keep the exclusion machine-local.

Not set on this machine. ccstack's effective-memory preview **must** apply these patterns, or its
preview will disagree with `/context` in exactly the monorepos where the preview matters most.

---

## 7. Doc-vs-reality discrepancies and unverified items

1. **`@import` cycle handling is undocumented.** The docs specify a 4-hop max and document cycle
   detection only for rules *symlinks*. Whether `a.md → b.md → a.md` is detected as a cycle or
   merely truncated at 4 hops is **unverified**. ccstack's own import resolver must implement
   explicit cycle detection regardless — do not assume the 4-hop cap saves you.

2. **Interaction between the 4-hop limit and the load-order concatenation is unspecified.** Is
   depth counted per-root-file or globally? Unverified. Assume per-root and note the assumption in
   the preview UI.

3. **Rules frontmatter is documented as `paths`-only.** Whether other keys are ignored, error, or
   are silently reserved is unverified. Preserve unknown keys.

4. **No `.claude/rules/` exists anywhere on this machine** (project or user), and only **one**
   `@import` (`@state.md`) exists across all project CLAUDE.md files. §2 and §3 are therefore
   largely doc-derived, and ccstack's rules/import engine has **no real local corpus to golden-test
   against**. Build synthetic fixtures; do not assume behavior is exercised.

5. **Managed tier is entirely unverifiable here** — `/Library/Application Support/ClaudeCode/`
   does not exist. Both the managed `CLAUDE.md` file and the `claudeMd` inline settings key are
   doc-only.

6. **Precedence within a directory when both `./CLAUDE.md` and `./.claude/CLAUDE.md` exist** is
   not explicitly documented — the docs present them as alternatives ("either"), but
   `sample-monorepo` has **both**. Whether both load, and in what order, is **unverified**. This is
   directly checkable with `/context` in that project and is worth resolving before shipping the
   preview.

7. **`AGENTS.md` is silently ignored.** Not a doc discrepancy, but a live footgun: `homebrew-tap`
   has an `AGENTS.md` and no `CLAUDE.md`, so its instructions never load. Four projects here have
   `AGENTS.md`.

---

## 8. How ccstack reads, previews, and writes the memory stack

### Reading — the effective stack for a directory `D`

1. Resolve the git root of `D` (needed for the auto-memory directory, which is repo-keyed).
2. Collect, in order: managed → `~/.claude/rules/**/*.md` → `~/.claude/CLAUDE.md` → for each
   ancestor directory from filesystem root down to `D`: `CLAUDE.md` then `CLAUDE.local.md` →
   `D/.claude/CLAUDE.md` → `D/.claude/rules/**/*.md` → auto-memory `MEMORY.md`.
3. Partition rules into unconditional (no `paths`) and on-demand (`paths` present). Render
   on-demand ones as a separate, clearly-labeled "loads only when matching files are read" group —
   they are not part of the startup context.
4. Expand `@import`s depth-first, max 4 hops, skipping code spans and fenced blocks, with your own
   cycle detection. If the project has external imports and
   `hasClaudeMdExternalIncludesApproved` is false, mark them **not loaded** and explain why.
5. Apply `claudeMdExcludes` (merged across all settings layers) against absolute paths.
6. Strip block-level HTML comments for the *preview*; keep them in the *editor*.
7. Truncate `MEMORY.md` at 200 lines / 25KB (measured after stripping frontmatter and block
   comments) and render the cut line.

The output is a provenance-tagged, ordered list of blocks with a running token/byte count. This is
the "effective config" view the spec calls for, and memory is the surface where it is most
valuable, because nothing in the CLI shows it before session start — `/context` only shows it
after.

### Writing

All memory files are **plain Markdown owned by the user** — small, git-tracked (except
`CLAUDE.local.md` and auto memory), and safe to write directly. This is the least hazardous
surface in ccstack: no JSON state file, no concurrent CLI writer, no secrets by design.

Two cautions:

- **Auto-memory files are Claude's, not the user's.** Claude reads and writes
  `~/.claude/projects/<enc>/memory/` *during a live session*. ccstack writing there races the
  running CLI. Editing auto memory should be read-mostly, with writes confined to explicit user
  action (edit / delete a topic file), never automated, and ideally refused while a session for
  that project is live.
- **`autoMemoryDirectory` at project scope is trust-gated.** Setting it in ccstack without the
  workspace being trusted produces a silent no-op. Show the trust state next to the control.

### Effect timing

| Change | Takes effect |
|--------|--------------|
| root/ancestor `CLAUDE.md`, `CLAUDE.local.md` | **new session** (re-read from disk after `/compact`) |
| subdirectory `CLAUDE.md` | on demand, next time Claude reads a file there |
| `.claude/rules/*.md` without `paths:` | new session |
| `.claude/rules/*.md` with `paths:` | on demand, next matching file read |
| `MEMORY.md` | new session (topic files: on demand, immediately) |
| `claudeMdExcludes`, `autoMemoryEnabled` | new session |

One useful asymmetry for the effect-status chip: **project-root CLAUDE.md survives `/compact`** —
Claude re-reads it from disk and re-injects it. Nested CLAUDE.md files are *not* re-injected and
reload only on the next file read in that subdirectory.

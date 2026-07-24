# Worktrees

> `.worktreeinclude` + the `worktree` settings object — what a fresh git worktree carries and how it branches · **Editable config** · **next worktree**

## What it is

Two related controls governing the git worktrees Claude Code creates:

- **`.worktreeinclude`** — a repo-root file (gitignore syntax) listing gitignored files to copy into
  every new worktree, so a fresh worktree gets `.env` and friends. **The least dangerous write
  target in the whole research corpus** — committed, plain text, no credentials, no reload caveat.
- **The `worktree` settings object** — governs which ref new worktrees branch from and how they're
  built. The prose docs document only `baseRef`; **three more sub-keys exist** in the shipped schema.

This surface matters for two owner-specific reasons: `"worktree": {"baseRef": "fresh"}` is **live in
the user's config**, and the owner's operating manual mandates *"one worktree per parallel agent,
always"* (4 repos already have `.claude/worktrees/`). It is also the one surface that **changes how
two others behave** — auto-memory keying and transcript directory naming — so getting it wrong makes
ccstack's project grouping visibly wrong.

## Where it lives

| Control | Path | Scope |
|---|---|---|
| `.worktreeinclude` | **`<repo-root>/.worktreeinclude`** — sibling of `.gitignore`, **not** in `.claude/` | one per repo; no global equivalent |
| `worktree` settings object | `worktree` key in each scope's `settings.json` | user / project / local |
| Worktree dirs (runtime) | `<repo>/.claude/worktrees/*` | Claude Code — listing only, never read contents |
| `WorktreeCreate`/`Remove` hooks | `hooks` in `settings.json` | see [hooks](hooks.md) |

> **The single most likely ccstack bug here:** writing `.worktreeinclude` to
> `.claude/.worktreeinclude`. It is at the **repo root** — the binary's copy routine resolves it
> relative to the git root, never the config dir.

## Configuration

### `.worktreeinclude` — the AND rule

Gitignore syntax, one pattern per line. **Only files that match a pattern AND are also gitignored
are copied** — tracked files are never duplicated (a worktree already has them):

| File | Matches a pattern? | Gitignored? | Copied? |
|---|:--:|:--:|:--:|
| `.env` | yes | yes | **yes** |
| `src/main.ts` (tracked) | yes | no | **no** |
| `node_modules/` | no | yes | no |

So a line naming a **tracked** file is a silent no-op — a lint opportunity. Applies to every
Claude-Code-created worktree (`--worktree`/`-w`, `EnterWorktree`, subagent `isolation: worktree`,
desktop parallel sessions, background isolation) but **not** to a `git worktree add` you run
yourself, and **not when a `WorktreeCreate` hook is configured** (§honest constraints). The binary
actively blocks symlink escape (`destination escapes worktree via committed symlink`) and a copy
failure is non-fatal (logged, not thrown).

### The `worktree` settings object — four keys, not one

| Sub-key | Type | Default | Semantics |
|---|---|---|---|
| `baseRef` | enum `"fresh"`\|`"head"` | `"fresh"` | Which ref new worktrees branch from |
| `symlinkDirectories` | string[] | none | Dirs to **symlink** from the main repo (avoid disk bloat) — none by default; examples `"node_modules"`, `".cache"` |
| `sparsePaths` | string[] | none | Dirs to include via `git sparse-checkout` (cone mode); paths outside are **not written to disk** |
| `bgIsolation` | enum `"worktree"`\|`"none"` | `"worktree"` | Isolation for **background sessions**; `"worktree"` blocks Edit/Write in the main checkout until `EnterWorktree`, `"none"` lets background jobs edit the working copy directly |

`additionalProperties: false`. Note the validator asymmetry from the binary: `bgIsolation` carries
`.catch(void 0)` (an invalid value silently falls back to undefined), while `baseRef` does **not**
(an invalid `baseRef` is a hard parse error) — ccstack must treat the two differently.

**`baseRef` in full:** `"fresh"` branches from `origin/<default-branch>` on the remote (the user's
setting); `"head"` branches from local `HEAD` (carries unpushed commits). A **branch name is not
accepted** — it is a two-value enum, so render a two-option control, never a free-text branch field.
`"fresh"` does network I/O (fetches if origin is >24h stale, capped at 5s), and **with no remote it
silently falls back to local `HEAD`** — so `"fresh"` is not a guarantee.

## How the data is structured and exposed

### On-disk shape

`.worktreeinclude` is plain gitignore-syntax text (canonical example: `.env` / `.env.local` /
`config/secrets.json`). The `worktree` object is a nested object inside `settings.json`
(`{"baseRef": "fresh"}` on this machine).

### ccstack's type model

Both have a place in the scanner's type model (`app/server/src/core/surface.ts`):

```ts
kind: "worktree-include"   tier: "EditableConfig"   // SURFACE_TIER["worktree-include"]
```

The `worktree` settings object lives inside `settings.json` (`kind: "settings"`, `EditableConfig`).
It resolves through `app/server/src/core/effective-config.ts`. As a plain nested `S.object` it falls
in the **`object-deep-merge`** class (per sub-key, higher tier wins) — **but confidence is split**:
`baseRef`/`bgIsolation` deep-merge cleanly (High by construction, same class as the proven
`sandbox.*` case); the **array sub-keys `symlinkDirectories`/`sparsePaths` have an unverified merge
rule** (concat vs replace — Low), so ccstack must render *those two per-source*, and only merge
`baseRef`/`bgIsolation`. Both `worktree-include` and `worktree` are `EditableConfig`, so both may be
handed to `writeSurfaceFile`.

### HTTP surface

`GET /api/worktrees` lists runtime worktrees, effective settings, source opinions, parsed include
patterns, and diagnostics. Operation preview/apply routes edit one worktree setting or the
project's `.worktreeinclude` through a reviewed diff.

## How ccstack handles it

- **Tier:** Editable config for both `.worktreeinclude` and the `worktree` settings object;
  **runtime, never write** for anything inside `.claude/worktrees/` (Claude Code's sweep owns it),
  and **never create/remove git worktrees** in v1 (destructive, outside the config-control remit).
- **Effect timing:** **next worktree**, not "restart" — even though `settings.md` classes `worktree`
  as startup-only, the user-visible truth is *next worktree creation* (existing worktrees keep their
  base). `.worktreeinclude` is read fresh off disk at creation time, so it has **no reload caveat at
  all**. Honest chips: `.worktreeinclude` → "Applies to the next worktree"; `baseRef` → "Applies to
  worktrees created from now on"; `bgIsolation` → "Applies to the next background session".
- **Toggle:** `baseRef` is a two-option control; the arrays are list editors; `.worktreeinclude` is
  a per-**project** pattern editor (never global — no global equivalent).
- **Reads:** parse `.worktreeinclude` as gitignore (preserve comments/blank lines); read `worktree`
  from every settings file with provenance; **list** `.claude/worktrees/*` (never read contents —
  a worktree is a full repo copy); read `.gitignore` for the two lints below. `git worktree list` is
  the correct oracle for what exists — run it **read-only**.
- **Writes:** `.worktreeinclude` and `baseRef` are green-light writes; `bgIsolation: "none"`,
  `symlinkDirectories`, and `sparsePaths` need warnings (below).

## Honest constraints

- **A `WorktreeCreate` hook silently kills `.worktreeinclude`** — the hook *replaces* the git code
  path entirely, unconditionally (on git repos too, not just non-git VCS). If a project has both a
  `.worktreeinclude` and a `WorktreeCreate` hook in effective config, the file is dead weight and
  the user almost certainly doesn't know. **Block the `.worktreeinclude` edit and explain**; this is
  a high-value drift check invisible from the CLI.
- **`bgIsolation: "none"` removes a safety property** — background jobs can edit the main checkout
  directly, which directly contradicts the owner's "never parallel agents on a shared tree" rule.
  Warn explicitly.
- **`symlinkDirectories` is a footgun:** symlinking `node_modules` means an `npm install` in one
  worktree mutates every other worktree and the main checkout — that's the point (disk bloat), but
  surface it. **`sparsePaths` too:** an agent in a sparse worktree cannot see paths outside the list.
- **Worktrees do NOT get their own memory or transcript grouping.** Memory is keyed by **git repo**,
  so every worktree shares one `~/.claude/projects/<enc>/memory/` — never present per-worktree
  memory. Transcript dirs encode the **worktree path** while the record `cwd` holds the **git root**,
  and git-created worktrees *move* their transcript on enter/exit (≥ 2.1.198) while **hook-created
  worktrees keep the launch-directory transcript**. So `cwd`-grouping is not merely preferable, it
  is the **only** correct rule — path-derived grouping is wrong in two different directions.
- **`symlinkDirectories`/`sparsePaths` array merge across scopes is genuinely unverified** — do not
  render a merged value for those two as authoritative; render per-source until probed. Likewise,
  **omit gitignore negation (`!`) from the editor** for v1 — its semantics under the AND rule are
  ambiguous.
- **One live defect on this machine:** `sample-untracked` has a `.claude/worktrees/` dir that is **not
  gitignored** (the other three repos gitignore it), so its subagent worktree shows as untracked
  noise in the main checkout. Real, actionable, invisible from the CLI — ccstack could flag it day
  one, and it alone justifies the surface.

## Build status

**Built for configuration and runtime inventory.** `core/worktrees.ts`, the worktree routes, and
the Worktrees screen show Git worktrees, effective worktree settings, `.worktreeinclude` patterns,
and drift/safety findings. User/project settings and include patterns support reviewed changes.

Creating, opening, or removing runtime worktrees remains a Git/Claude responsibility; ccstack does
not turn a configuration editor into a second worktree lifecycle manager.

## Source

`docs/formats/worktrees.md` (§2 `.worktreeinclude` + the AND rule, §3 the four-key `worktree`
object, §4 the hooks, §5 cross-surface interactions, §7 doc-vs-reality, §8 ccstack guidance).
Cross-refs: `settings.md` §3.9 (`worktree` row), `hooks.md` §4.6 (`WorktreeCreate`/`Remove`),
`transcripts.md` §1 + `memory.md` (keying), `effective-config.ts` (`object-deep-merge`).

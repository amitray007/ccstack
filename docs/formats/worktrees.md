# Format reference — Worktrees

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: official docs (`/en/worktrees`, `/en/hooks`) + `strings -a` against the
> 2.1.215 Mach-O binary + the live corpus under `/Users/example/code/projects/`.
> **Where docs and reality disagree, reality is recorded and called out in §7.**
>
> Everything here was read-only. **No git worktree was created in any of the user's
> repositories**, and no config was mutated.
>
> Closes the `.worktreeinclude` + worktree-settings gap in
> `docs/surface-inventory.md` §2.3.

Doc sources:
- https://code.claude.com/docs/en/worktrees (primary)
- https://code.claude.com/docs/en/hooks (`WorktreeCreate` / `WorktreeRemove`)
- https://code.claude.com/docs/en/sub-agents (`isolation: worktree` frontmatter)

Companion docs: `hooks.md` §4.6 (hook events), `transcripts.md` §1 (path encoding),
`memory.md` (auto-memory keying), `settings.md` §3.9 (key table row).

---

## 1. Why this surface matters for ccstack

Two independent reasons, both specific to this owner:

1. **The `worktree` settings object is live in their config.**
   `/Users/example/.claude/settings.json` carries `"worktree": {"baseRef": "fresh"}` —
   a real, non-default-shaped value ccstack must render and round-trip.
2. **The owner is worktree-heavy by policy.** Their global operating manual mandates
   *"one worktree per parallel agent, always"* and *"never run parallel builder/reviewer
   agents on a shared working tree."* Four repos on this machine already have
   `.claude/worktrees/` directories (§6).

Worktrees are also the one surface that **changes how two other surfaces behave** —
auto-memory keying and transcript directory naming (§5). Getting them wrong makes
ccstack's project grouping visibly wrong.

---

## 2. `.worktreeinclude` — the file format

### 2.1 Location and identity

| Property | Value |
|---|---|
| Path | **Project root** — `<repo-root>/.worktreeinclude` |
| **Not** in `.claude/` | Correct. It is a sibling of `.gitignore`, not a `.claude/` member |
| Badge | *committed* (per the official `.claude` directory map) |
| Syntax | **`.gitignore` syntax** |
| Scope | One per repository root. No user-scope or global equivalent exists |
| Encoding | Plain text, one pattern per line |

> ⚠️ **The single most likely ccstack bug here** is writing this file to
> `.claude/.worktreeinclude`. It is at the **repo root**. The binary's copy routine
> resolves it relative to the git root, never the config dir.

### 2.2 The copy rule — an AND, not an OR

This is the rule that surprises people:

> **Only files that match a pattern AND are also gitignored are copied.**

| File state | Matches a `.worktreeinclude` pattern? | Gitignored? | Copied? |
|---|:--:|:--:|:--:|
| `.env` | yes | yes | **yes** |
| `src/main.ts` (tracked) | yes | no | **no** — tracked files are never duplicated |
| `node_modules/` | no | yes | **no** |
| `dist/build.js` | no | no | **no** |

The rationale is stated in the docs: *"Only files that match a pattern and are also
gitignored are copied, so tracked files are never duplicated."* A worktree already
has every tracked file by virtue of being a checkout; copying them would be both
redundant and a source of divergence.

**Consequence for ccstack:** a `.worktreeinclude` line that names a *tracked* file is
a **silent no-op**. This is worth surfacing as a lint — the user will otherwise
believe the file is being carried across and it never is.

### 2.3 Example

The canonical example from the docs, carrying two env files and a secrets config:

```text
.env
.env.local
config/secrets.json
```

**No `.worktreeinclude` exists anywhere on this machine.** Verified:

```bash
find /Users/example/code/projects -maxdepth 3 -name ".worktreeinclude"   # → no results
```

So the example above is the documented one, not an observed one. Given the owner runs
one worktree per parallel agent and several of their repos carry `.env` files, this is
arguably a **missing** file rather than an unneeded one — see §8.3.

### 2.4 Where it applies

Applies to **every worktree Claude Code creates with git**:

| Creation path | `.worktreeinclude` honored? |
|---|:--:|
| `claude --worktree <name>` / `-w` | **yes** |
| `EnterWorktree` tool (Claude creates one mid-session) | **yes** |
| Subagent worktrees (`isolation: worktree` frontmatter) | **yes** |
| Desktop app parallel sessions | **yes** |
| Background-session isolation | **yes** |
| `git worktree add` run by you | **no** — Claude Code is not involved |
| **A `WorktreeCreate` hook is configured** | **NO** — see §2.5 |

### 2.5 The gotcha: a `WorktreeCreate` hook bypasses the file entirely

Documented verbatim:

> *"Because the hook replaces the default git behavior, `.worktreeinclude` is not
> processed when you use `--worktree`. Copy any local configuration files inside your
> hook script instead."*

The hook is intended for non-git VCS (SVN, Perforce, Mercurial), but the bypass is
**unconditional** — it is a consequence of the hook *replacing* the git code path, not
of the VCS being non-git. Configure a `WorktreeCreate` hook on a perfectly ordinary git
repo and `.worktreeinclude` stops working there too.

> **ccstack must warn about this combination.** If a project has *both* a
> `.worktreeinclude` file *and* a `WorktreeCreate` hook resolved into its effective
> config, the `.worktreeinclude` is dead weight and the user almost certainly does not
> know. This is a cheap, high-value drift check of exactly the kind the product exists
> to catch — it is invisible from the CLI.
>
> Confidence: **High** (explicitly documented, and structurally implied by the hook
> being a replacement rather than an augmentation).

### 2.6 Safety rails found in the binary

`strings -a` surfaces three error paths not present in the prose docs — evidence the
copy step is defensively coded:

```
.worktreeinclude copy: realpath(${t}) failed: ${…}
.worktreeinclude entry: destination escapes worktree via committed symlink: ${p}
.worktreeinclude: ${u.join(…)}
```

Two conclusions ccstack can rely on:

1. **A copy failure is non-fatal** — these are logged at a `level`, not thrown. A
   `.worktreeinclude` naming a missing file degrades quietly rather than failing
   worktree creation.
2. **Symlink escape is actively blocked.** A committed symlink whose destination
   escapes the worktree is refused by name. This matches the sibling hardening in
   §3.3 (worktree creation refuses symlinked `.claude` paths as of 2.1.212).

Confidence: **High** — exact strings from the shipped binary.

---

## 3. The `worktree` settings object

### 3.1 Full schema — from the binary, not the docs

The zod schema extracted verbatim from the 2.1.215 binary. **The official
`/en/worktrees` page documents only `baseRef`; three further sub-keys exist.**

| Sub-key | Type | Default | Semantics |
|---|---|---|---|
| `baseRef` | enum `"fresh"` \| `"head"` | `"fresh"` | Which ref new worktrees branch from. See §3.2 |
| `symlinkDirectories` | string[] | *none* | Directories to **symlink** from the main repo into worktrees, to avoid disk bloat. **No directories are symlinked by default** — must be explicitly configured. Binary's own examples: `"node_modules"`, `".cache"`, `".bin"` |
| `sparsePaths` | string[] | *none* | Directories to include when creating worktrees, via `git sparse-checkout` (**cone mode**). "Dramatically faster in large monorepos — only the listed paths are written to disk" |
| `bgIsolation` | enum `"worktree"` \| `"none"` | `"worktree"` | Isolation mode for **background sessions** in this repo. `"worktree"` blocks Edit/Write in the main checkout until `EnterWorktree` is called. `"none"` lets background jobs edit the working copy directly |

The object's own description string: *"Git worktree configuration for `--worktree`
flag."* — which undersells it, since `baseRef` explicitly also governs `EnterWorktree`
and agent isolation.

Raw schema evidence:

```js
worktree: S.object({
  symlinkDirectories: S.array(S.string()).optional().describe('Directories to symlink from main repository to worktrees to avoid disk bloat. Must be explicitly configured - no directories are symlinked by default. Common examples: "node_modules", ".cache", ".bin"'),
  sparsePaths: S.array(S.string()).optional().describe("Directories to include when creating worktrees, via git sparse-checkout (cone mode). Dramatically faster in large monorepos — only the listed paths are written to disk."),
  baseRef: S.enum(["fresh","head"]).optional().describe("Which ref new worktrees branch from. 'fresh' (default) branches from origin/<default-branch> for a clean tree. 'head' branches from your current local HEAD so unpushed commits and feature-branch state are present. Applies to --worktree, EnterWorktree, and agent isolation."),
  bgIsolation: S.enum(["worktree","none"]).optional().catch(void 0).describe("Isolation mode for background sessions in this repo. 'worktree' (default) blocks Edit/Write in the main checkout until EnterWorktree is called. 'none' lets background jobs edit the working copy directly.")
}).optional().describe("Git worktree configuration for --worktree flag.")
```

Note `bgIsolation` carries `.catch(void 0)` — an **invalid value falls back to
undefined rather than erroring**. `baseRef` does *not* have `.catch`, so an invalid
`baseRef` is a hard parse error. ccstack's validator should treat these two differently.

Confidence: **High** for all four keys (verbatim binary schema). Confidence **Medium**
on `symlinkDirectories`/`sparsePaths` *runtime* behavior — the schema is definitive
about intent, but neither was exercised (creating worktrees in the user's repos was
out of bounds).

### 3.2 `baseRef` — every value

| Value | Branches from | When to use |
|---|---|---|
| **`"fresh"`** (default) | `origin/<default-branch>` on the **remote**, usually `main` | Clean tree matching the remote. The user's live setting |
| `"head"` | Your current local `HEAD` | Carries unpushed commits and feature-branch state. Use when isolating subagents that must operate on in-progress work |

Behavioral detail that matters:

- **`"head"` inside a worktree resolves to *that worktree's* `HEAD`**, not the main
  checkout's. Nested worktree creation therefore chains.
- **A branch name is not accepted.** `baseRef` is a two-value enum; to start a worktree
  from a specific existing branch you must use `git worktree add` directly. ccstack must
  render this as a two-option control, never a free-text branch field.
- **`"fresh"` does network I/O.** Claude Code keeps `origin/HEAD` current: if the repo
  has not been fetched in 24 hours it fetches the default branch, **capped at five
  seconds**, falling back to the locally cached ref on failure. With no remote
  configured, or when `origin/HEAD` is neither cached nor fetchable, a `"fresh"`
  worktree **silently falls back to local `HEAD`** — i.e. behaves as `"head"`.
  *(Before v2.1.208 a fresh worktree used whatever `origin/HEAD` was already cached.)*

> **ccstack honesty requirement:** `"fresh"` is not a guarantee. On a repo with no
> remote it is indistinguishable from `"head"`. If ccstack shows a per-project
> effective-config view, a repo lacking `origin` should annotate `baseRef: fresh` with
> *"no remote — resolves to local HEAD"*.

`baseRef` also governs **worktree name reuse**. Passing `--worktree` an existing name
reopens that worktree; with `"fresh"` it *resets to the default branch* rather than
continuing at its old tip, but only when all of: no uncommitted changes or untracked
files, still on the branch Claude Code created, and either no commits of its own or its
PR was merged and remote branch deleted. Anything else reopens at the old tip, as does
**any** reuse when `baseRef` is `"head"` or the name is a PR number.

### 3.3 Reload timing

`settings.md` §3.13 classes `worktree` as **startup-only**. That is correct and worth
restating precisely, because the reason is structural rather than a watcher gap:
`worktree` is consumed at the moment a worktree is *created*. There is no live state to
re-derive.

| Change | Takes effect |
|---|---|
| `worktree.baseRef` | **Next worktree creation.** Existing worktrees are unaffected — they are already branched |
| `worktree.bgIsolation` | Next background session |
| `worktree.symlinkDirectories` / `sparsePaths` | Next worktree creation |
| `.worktreeinclude` | Next worktree creation. Read fresh from disk each time — **not** a settings key, so no restart needed |

**`.worktreeinclude` is the one part of this surface with no reload caveat at all.**
It is read off disk at creation time. ccstack can edit it and truthfully say
"applies to the next worktree" with no restart chip.

### 3.4 Merge class

`worktree` is a **nested object**, so it falls under the deep-merge class empirically
pinned in `merge-semantics-tests.md` §5 (which proved `sandbox.*` deep-merges; `worktree`
has the identical schema shape — a plain `S.object` of optional scalars/arrays).

| Aspect | Rule | Confidence |
|---|---|---|
| `worktree` object across scopes | **Deep-merge**, per sub-key, higher tier wins | **High by construction, Medium by direct observation** — same class as the proven `sandbox.*` case; not separately probed |
| `symlinkDirectories` / `sparsePaths` arrays | Ambiguous: array-concat vs replace was **not** tested | **Low — do not guess** |

> ccstack must **not** render a merged view of `symlinkDirectories`/`sparsePaths` as
> authoritative until that array rule is probed. Render per-source for those two, merged
> for `baseRef`/`bgIsolation`. This is the one place in this doc where the honest answer
> is "unverified" — see §9.

### 3.5 Related keys that are not in the `worktree` object

| Key | Relevance |
|---|---|
| `cleanupPeriodDays` | Governs the periodic sweep that removes **subagent and background-session** worktrees. Never removes `--worktree` worktrees |
| `disableAgentView` | Disables `--bg` / the agent daemon, and with it background-session worktree isolation |

---

## 4. `WorktreeCreate` / `WorktreeRemove` hooks

Both events are confirmed in the binary (63 and 42 occurrences of `WorktreeCreate` /
`WorktreeRemove` respectively, plus dedicated `WorktreeCreateHook` and
`WorktreeRemoveHook` symbols).

**Full event semantics, input schema, and matcher rules live in `hooks.md` §4.6 —
not duplicated here.** What belongs in *this* doc is only the worktree-side consequence:

| Fact | Consequence |
|---|---|
| `WorktreeCreate` **replaces** the default `git worktree` logic entirely | `.worktreeinclude` is not processed (§2.5); the hook script must copy files itself |
| The hook **must print the created directory path** on stdout | Printing anything else makes Claude Code fail to enter the worktree at startup: it prints an error naming the path and exits code 1. *(Before v2.1.205 this crashed the session; with `-p` it stalled ~30s then exited 0.)* |
| The hook can place worktrees **anywhere**, not just `.claude/worktrees/` | ccstack cannot assume the standard location when a `WorktreeCreate` hook is present |
| A hook-created worktree **keeps its transcript at the launch directory** | Diverges from git-created worktrees — see §5.2 |
| `WorktreeRemove` pairs with it for cleanup when the session ends | Absent a `WorktreeRemove` hook, hook-created worktrees are never cleaned up by Claude Code |

The documented non-git example (SVN), for orientation only:

```json
{
  "hooks": {
    "WorktreeCreate": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "bash -c 'NAME=$(jq -r .name); DIR=\"$HOME/.claude/worktrees/$NAME\"; svn checkout https://svn.example.com/repo/trunk \"$DIR\" >&2 && echo \"$DIR\"'"
          }
        ]
      }
    ]
  }
}
```

Note the shape: **no `matcher` key**. Worktree events are not tool events.

**No `WorktreeCreate` or `WorktreeRemove` hook is configured anywhere on this machine.**
The only hook in `~/.claude/settings.json` is a `SubagentStart` tldraw hook.

---

## 5. How worktrees interact with other surfaces

Both of these are **already established elsewhere**; they are cross-referenced here
because they are the two places a worktree silently changes another surface's behavior,
and a reader arriving at this page needs the pointer.

### 5.1 Auto-memory — worktrees SHARE a memory directory

Memory is keyed by **git repository**, not by working directory. Every worktree of a
repo therefore resolves to the **same** `~/.claude/projects/<enc>/memory/` directory.

→ See `transcripts.md` and `memory.md`. **Not restated here.**

ccstack consequence: do **not** present per-worktree memory. One repo, one memory store.
A UI that lists a memory dir per worktree path is showing the same files N times.

### 5.2 Transcript directories — a real divergence

The transcript directory encodes the **worktree path**, while the `cwd` field inside the
records holds the **git root**. Grouping sessions by directory name therefore scatters
one repo's sessions across several directories; grouping must be on `cwd`.

→ Documented in `transcripts.md` §1 (and summarized in `formats/README.md` §1.7).
**Not restated here.**

Two refinements this page adds:

- **Since 2.1.198**, entering or exiting a worktree *moves* the transcript: Claude Code
  re-records the session under the session's new working directory, the same way `/cd`
  does, so `/desktop` and `--resume` find it there. Exiting moves it back.
- **A worktree created by a `WorktreeCreate` hook keeps its transcript at the launch
  directory** — it does not move. So the encoding rule differs by *how the worktree was
  made*, which is not recoverable from the path alone.

> ccstack consequence: the `cwd`-grouping rule is not merely preferable, it is the
> **only** correct rule. Path-derived grouping is wrong for git worktrees (dir = worktree
> path) *and* wrong for hook worktrees (dir = launch path) in two different directions.

### 5.3 What a worktree shares with the main checkout

Relevant because each of these is a surface ccstack renders, and per-worktree
duplication would be a bug:

| Shared | Since | Detail |
|---|---|---|
| The repo's `.git` directory | always | Sandboxing explicitly allows these writes, so `git commit` works inside a sandboxed worktree |
| **Project-scope plugins** | 2.1.200 | Plugins installed at project scope from the main checkout also load in worktrees of the same repo — no reinstall per worktree |
| **Permission approvals** | 2.1.211 | "Yes, don't ask again" in a worktree saves to the **main checkout's** `.claude/settings.local.json`, applies everywhere, and survives worktree removal. *Before 2.1.211 the approval was saved inside the worktree, applied nowhere else, and was lost on removal* |

All three apply regardless of whether the worktree came from `--worktree`,
`git worktree add`, or the desktop app.

> The 2.1.211 permission change is a **live drift source on this machine**: any
> "don't ask again" granted in a worktree before that version was written into a
> worktree that has since been removed, and is simply gone. ccstack cannot recover
> those, but should not be surprised by `settings.local.json` files inside worktree
> directories if any survive.

---

## 6. Live corpus on this machine

| Fact | Value |
|---|---|
| `worktree` settings object | `{"baseRef": "fresh"}` in `/Users/example/.claude/settings.json` (user scope) |
| Any project-scope `worktree` key | **none found** |
| `.worktreeinclude` files | **none** anywhere under `/Users/example/code/projects` |
| `WorktreeCreate` / `WorktreeRemove` hooks | **none** |
| Repos with `.claude/worktrees/` | 4 |

Repos with worktree directories:

| Repo | `.claude/worktrees/` contents | `worktrees` in `.gitignore`? |
|---|---|:--:|
| `/Users/example/code/projects/sample-app` | `02-registry`, `03-routing`, `04-proxy`, `05-providers`, `06-picker`, … | **yes** |
| `/Users/example/code/projects/sample-untracked` | `agent-a6b3fc4a08883f8fd` | **no** |
| `/Users/example/code/projects/sample-library` | *(empty)* | **yes** |
| `/Users/example/code/projects/sample-cli` | *(empty)* | **yes** |

Two things worth reading off this table:

1. **`sample-app` shows the owner's documented workflow in the wild** — five
   numbered, hand-named worktrees, exactly the "one worktree per parallel unit"
   pattern from their operating manual. These are `--worktree`-style named
   worktrees, which the periodic sweep **never** removes.
2. **`sample-untracked`'s `agent-…` worktree is a subagent worktree** (the `agent-` prefix plus
   a hex session id), and **`sample-untracked` does not gitignore `.claude/worktrees/`** — so
   that worktree's contents show up as untracked files in the main checkout. The docs
   explicitly recommend the gitignore entry. This is a real, actionable, currently-live
   config defect that ccstack could flag on day one, and it is invisible from the CLI.
   The other three repos get it right, which makes `sample-untracked` a genuine outlier rather
   than a stylistic choice.

---

## 7. Doc vs reality

| # | Claim | Source | Reality | Impact |
|---|---|---|---|---|
| 1 | The `worktree` settings object has one key, `baseRef` | `/en/worktrees` documents only `baseRef` | **Four keys**: `baseRef`, `symlinkDirectories`, `sparsePaths`, `bgIsolation` — all in the shipped zod schema | **High.** A ccstack settings editor built from the prose page would drop three real keys and could strip them on round-trip |
| 2 | `worktree` is *"configuration for `--worktree` flag"* | binary's own `.describe()` | `baseRef`'s own description contradicts it: *"Applies to `--worktree`, `EnterWorktree`, and agent isolation"* | Low. Binary self-inconsistency; the narrower string is the stale one |
| 3 | `"fresh"` branches from `origin/<default-branch>` | `/en/worktrees` + schema | True **only when a remote exists and is reachable**. Otherwise silently falls back to local `HEAD` | Medium. `baseRef: "fresh"` is not a guarantee; ccstack should not present it as one |
| 4 | `.worktreeinclude` copies the files you list | reasonable reading of the docs | Copies only files that are listed **AND gitignored**. Listing a tracked file is a silent no-op | Medium. A lint opportunity |
| 5 | The `WorktreeCreate` bypass is a non-git-VCS concern | framing of `/en/worktrees` §Non-git | The bypass is **unconditional** — any `WorktreeCreate` hook disables `.worktreeinclude`, on git repos too | Medium. Drives the §2.5 warning |
| 6 | Transcript location follows the worktree | `/en/worktrees` (2.1.198+) | True for git-created worktrees; **hook-created worktrees keep the launch-directory transcript** | Medium. Confirms `cwd`-grouping is mandatory, not merely better |

None of these are errors of fact in the docs so much as **omissions that a config
editor cannot afford**. Item 1 is the load-bearing one.

---

## 8. ccstack guidance

### 8.1 Read

| Path | Read? | Notes |
|---|:--:|---|
| `<repo>/.worktreeinclude` | **yes** | Parse as gitignore syntax. Preserve comments and blank lines byte-faithfully |
| `worktree` key in every settings file in the scope chain | **yes** | Render per-sub-key with provenance |
| `<repo>/.claude/worktrees/*` | **yes, listing only** | Useful for the "what's live" view. **Never** read file *contents* out of a worktree as though it were config — a worktree contains a full copy of the repo |
| `<repo>/.gitignore` | **yes** | Needed for two checks: the AND-rule lint (§2.2), and whether `.claude/worktrees/` is ignored (§6) |

`git worktree list` is the correct oracle for what actually exists — but note the
owner's own rule: *"Before any branch op when multiple worktrees are live, run
`git worktree list` first."* ccstack should run it **read-only** and never mutate.

### 8.2 Write

| Target | Write? | Rationale |
|---|:--:|---|
| `.worktreeinclude` | **YES — ccstack should own this** | See §8.3 |
| `worktree.baseRef` | **yes** | Two-value enum, safe, reversible, user-visible |
| `worktree.bgIsolation` | **yes, with a warning** | `"none"` lets background jobs edit the main checkout directly — it *removes* a safety property. Warn explicitly; this directly contradicts the owner's "never parallel agents on a shared tree" rule |
| `worktree.symlinkDirectories` | **yes, with a caveat** | Symlinking `node_modules` into worktrees means a `npm install` in one worktree mutates every other worktree and the main checkout. That is the *point* (disk bloat) but it is also a real footgun. Surface it |
| `worktree.sparsePaths` | **yes, with a caveat** | Paths outside the list are **not written to disk** in the worktree. An agent in that worktree cannot see them. Silent and confusing if forgotten |
| Anything inside `.claude/worktrees/` | **NO** | Runtime state. Claude Code's sweep owns it |
| Creating or removing git worktrees | **NO** (v1) | Destructive and outside the "config control surface" remit. `git worktree remove` on a dirty worktree destroys work. If ever added, it must be behind an explicit confirm showing the dirty-state check |

### 8.3 Should ccstack edit `.worktreeinclude`? — **Yes**

This is the question the brief asks, and the answer is an unusually clear yes:

1. **It is committed, plain-text, gitignore-syntax, and repo-root scoped.** It is the
   *least* dangerous file in this entire research corpus — no credentials, no runtime
   state, no merge semantics, no reload caveat.
2. **The owner's workflow needs it and does not have it.** One worktree per parallel
   agent, four repos already using worktrees, and **zero** `.worktreeinclude` files.
   Every fresh worktree those agents get is missing `.env`. That is a concrete,
   recurring papercut ccstack can remove.
3. **It fits the truth-repo/materializer model exactly** — a small committed file with
   a clean text format is precisely what the materializer is for.
4. **It has a natural lint** (§2.2's AND-rule) that gives ccstack something to *say*,
   not just a text box.

Design notes for the editor:

- Offer it as a **per-project** control, never global — there is no global equivalent.
- Show, for each pattern, whether it currently matches any gitignored file. Three
  states: *matches N files* · *matches nothing* · *matches only tracked files (no-op)*.
- Pre-populate suggestions from files that are gitignored **and** commonly needed:
  `.env`, `.env.local`, `.env.*`. Suggest, do not auto-write.
- **Block the write and explain** if a `WorktreeCreate` hook is in the project's
  effective config (§2.5) — editing the file there is pure theater.

### 8.4 Effect-timing copy

ccstack must not overstate immediacy. Accurate chips:

| Control | Chip |
|---|---|
| `.worktreeinclude` | **"Applies to the next worktree."** No restart needed |
| `worktree.baseRef` | **"Applies to worktrees created from now on."** Existing worktrees keep their base |
| `worktree.bgIsolation` | **"Applies to the next background session."** |
| `worktree.symlinkDirectories` / `sparsePaths` | **"Applies to the next worktree."** |

Note none of these say "restart Claude Code" — that framing is wrong here even though
`settings.md` classes `worktree` as startup-only. The user-visible truth is *next
worktree creation*, which is both more accurate and more useful.

### 8.5 Drift checks worth shipping

Ranked by value-to-cost, all computable from files ccstack already reads:

| # | Check | Live hit on this machine? |
|---|---|:--:|
| 1 | `.claude/worktrees/` exists but is not gitignored | **YES — `sample-untracked`** |
| 2 | `.worktreeinclude` present **and** a `WorktreeCreate` hook configured → file is inert | no |
| 3 | `.worktreeinclude` pattern matches only tracked files → silent no-op | n/a (no such files) |
| 4 | `baseRef: "fresh"` on a repo with no `origin` remote → silently behaves as `"head"` | not surveyed |
| 5 | `.worktreeinclude` in the wrong place (`.claude/.worktreeinclude`) | no |
| 6 | Repo has worktrees but no `.worktreeinclude`, and has gitignored `.env*` files | **likely — worth surveying** |

Check 1 is real, live, and currently costing the owner untracked-file noise in
`sample-untracked`. It alone justifies the surface.

---

## 9. Unverified — stated honestly

Per the method used throughout this corpus, absence of a probe is recorded rather than
resolved by inference.

| Claim | Status | Why not verified |
|---|---|---|
| `symlinkDirectories` / `sparsePaths` **array merge rule** across scopes (concat+dedupe vs replace) | **Unverified — Low confidence** | Would require creating worktrees in a sandbox repo across three settings tiers. Not attempted; the schema alone does not disambiguate |
| `symlinkDirectories` / `sparsePaths` runtime behavior | **Documented, not observed** | Verifying means creating real worktrees; the brief forbids doing so in the user's repos, and a synthetic repo would not test the interesting monorepo case |
| Whether `worktree` deep-merges across scopes | **High by construction, Medium by observation** | Same schema class as `sandbox.*`, which `merge-semantics-tests.md` §5 proved deep-merges two-sidedly. Not separately probed |
| `bgIsolation` behavior | **Documented + schema, not observed** | Requires a background session in a real repo |
| Exact `.worktreeinclude` pattern-matching edge cases (negation `!`, directory patterns, `**`) | **Assumed gitignore-complete** | Docs say "`.gitignore` syntax" without qualification. Negation semantics under the AND-rule are genuinely ambiguous: does `!foo` un-match, or un-gitignore? **ccstack should not offer negation patterns in its editor until this is probed** |

The negation question in the last row is the one gap most likely to bite a naive
implementation, and the mitigation is cheap: omit `!` from the editor's supported
syntax for v1 and say so.

---

## 10. Summary for the plan

- **`.worktreeinclude` is a green-light write target** — committed, plain text, no
  reload caveat, and demonstrably missing from a workflow that needs it.
- **The `worktree` settings object has four keys, not one.** The prose docs cover
  `baseRef` only; ccstack must read the other three or risk stripping them.
- **Three of the four keys are safe to edit; `bgIsolation: "none"` needs a warning**
  because it removes an isolation guarantee the owner's own rules depend on.
- **One live defect found**: `sample-untracked` does not gitignore `.claude/worktrees/`.
- **Worktrees do not get their own memory or their own transcript grouping** — one
  repo, one memory store, group on `cwd`. Cross-referenced, not restated.
- **One genuine unknown**: the array-merge rule for `symlinkDirectories`/`sparsePaths`,
  and gitignore-negation semantics under the AND-rule. Both are cheap to probe later
  and should not block v1 if the editor scopes around them.

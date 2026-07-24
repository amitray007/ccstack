# Format reference — Agent memory (`.claude/agent-memory/<agent>/MEMORY.md`)

> Validated against **Claude Code 2.1.215**. Behaviour marked **[probed]** was verified against
> the real binary in a `CLAUDE_CONFIG_DIR` sandbox (technique: `merge-semantics-tests.md` §1).
> The user's live config was proven byte-identical before and after; no `agent-memory/` directory
> was created anywhere in it.
>
> **Nothing of this surface exists on this machine.** No `~/.claude/agent-memory/`, no
> `agent-memory-local/`, and **not one of the agents in `~/.claude/agents/` or any project's
> `.claude/agents/` sets the `memory:` field** (verified by grep across all live agent
> directories). Every example below is either constructed in the sandbox and labelled as such, or
> quoted from the binary. **No real-world example of this format exists to harvest**, and none is
> invented here.
>
> Cross-reference, do not conflate: [`memory.md`](./memory.md) covers `CLAUDE.md`, `@import`,
> `.claude/rules`, and the **auto-memory** at `~/.claude/projects/<enc>/memory/`. This document
> covers only **per-subagent memory**, which is a different directory, a different lifecycle, and
> a different owner.
>
> Primary sources: <https://code.claude.com/docs/en/sub-agents> · <https://code.claude.com/docs/en/memory>

---

## 0. The answer ccstack needs first

**Agent memory is Claude-written runtime state, not user-authored configuration.** The `memory:`
field on an agent is config — one enum value, safe to edit. The `MEMORY.md` files it points at
are written by a memory-extraction subagent during sessions, and **ccstack must not author,
reformat, or round-trip them.** Treat the field as config and the files as data: list, view,
delete, git-diff — never rewrite.

This is the one surface in the formats set where the read/write asymmetry is total.

---

## 1. The two halves

| | The `memory:` field | The `MEMORY.md` files |
|---|---|---|
| Lives in | `.claude/agents/<name>.md` frontmatter | `.claude/agent-memory/<agentType>/MEMORY.md` |
| Written by | the user (and ccstack) | **Claude**, via a memory-extraction subagent |
| Nature | configuration | runtime state / learned content |
| ccstack may write? | **yes** | **no** (delete-only) |
| Version-controlled? | yes, with the agent | `agent-memory/` yes; `agent-memory-local/` **no** (§3.1) |

---

## 2. The `memory` frontmatter field

Recovered schema description, verbatim from the 2.1.215 binary:

> "Scope for auto-loading agent memory files. `'user'` — `~/.claude/agent-memory/<agentType>/`,
> `'project'` — `.claude/agent-memory/<agentType>/`, `'local'` — `.claude/agent-memory-local/<agentType>/`"

| Property | Value |
|---|---|
| Key | `memory` |
| Type | string enum |
| Values | `user` \| `project` \| `local` |
| Default | absent ⇒ **no memory is loaded**. It is strictly opt-in |
| Required | no |

It sits alongside `tools`, `disallowedTools`, `model`, `skills`, `maxTurns`, `background`,
`effort`, `permissionMode`, `observer` in the same agent-definition schema — see
[`agents.md`](./agents.md) for the full field set.

### 2.1 Invalid values are warned-and-ignored, and the agent still loads **[probed]**

An agent declaring `memory: bogusvalue` produced exactly:

```
[DEBUG] Agent file <path>/memprobe2.md has invalid memory value 'bogusvalue'.
        Valid options: user, project, local
```

and the agent **still loaded and was invocable**. Two consequences:

- ccstack should validate `memory` against the enum and surface the same three options, using
  the loader's own wording.
- A bad value is a **silent degradation**, not a failure: the agent works, memory just never
  loads. The warning appears only at DEBUG level, so nothing surfaces it to the user. This is a
  detectable anomaly worth reporting — it belongs with the near-miss-extension diagnostic in
  [`workflows.md` §6](./workflows.md#6-diagnostics-ccstack-can-surface).

### 2.2 Directory naming: `<agentType>`, not the filename

The path segment is the **agent type** — the name Claude uses to invoke the subagent. For a
file-defined agent that is the frontmatter `name` (see [`agents.md`](./agents.md), where the
`name`-vs-filename divergence and the four `sample-workspace` collisions are documented). Two agents that
collide on `name` would therefore **share one memory directory**. Given `sample-workspace` has four such
collisions live, ccstack should treat a `memory:` field on any agent whose name collides as a
flagged ambiguity rather than rendering a clean path.

---

## 3. Locations

| `memory:` value | Path | Scope | Committed? |
|---|---|---|---|
| `user` | `~/.claude/agent-memory/<agentType>/MEMORY.md` | all projects (honours `CLAUDE_CONFIG_DIR`) | user's own repo, if any |
| `project` | `<repo>/.claude/agent-memory/<agentType>/MEMORY.md` | this project, **shared via VCS** | **yes** |
| `local` | `<repo>/.claude/agent-memory-local/<agentType>/MEMORY.md` | this project **and this machine** | **no** |

### 3.1 `agent-memory-local/` is on Claude Code's own gitignore list — `agent-memory/` is not

Recovered from the binary's recommended-ignore list, alongside the other machine-local state:

```
**/.claude/scheduled_tasks.lock      **/.claude/worktrees/
**/.claude/scheduled_tasks.json      **/.claude/checkpoints/
**/.claude/routines/.state/          **/.claude/mailbox/
**/.claude/agent-registry.json       **/.claude/agent-memory-local
**/.claude/first-run                 **/.claude/assistant-daemon-state.json
```

`agent-memory-local` appears; **`agent-memory` deliberately does not**. The distinction is
confirmed by the scope guidance the binary injects into the extraction subagent:

> - "Since this memory is user-scope, keep learnings general since they apply across all projects"
> - "Since this memory is **project-scope and shared with your team via version control**, tailor your memories to this project"
> - "Since this memory is local-scope (**not checked into version control**), tailor your memories to this project and machine"

**Consequences for ccstack:**

- `agent-memory/` is **intended to be committed**. It will appear in `git status` and in the truth
  repo. ccstack should expect it under version control and must not offer to gitignore it.
- `agent-memory-local/` must be **excluded from any adoption or backup flow**, exactly like
  `~/.claude.json` is excluded per `README.md` §1.3 — it is machine state, and its contents are
  model-extracted material that may quote session content verbatim.
- ccstack can usefully **check that `.gitignore` covers `agent-memory-local/`** and offer to add
  it, using Claude Code's own recommended pattern.

---

## 4. File format

`MEMORY.md` is **markdown with optional YAML frontmatter**. The binary's scanner destructures
both `content` and `frontmatter` from each parsed file, and indexes headings with `^#{1,6}\s+`.

There is **no schema**. No required fields, no validated frontmatter keys, no enforced section
structure. The content is whatever the extraction subagent wrote.

Constructed sandbox example — **not harvested; no real example exists on this machine**:

```markdown
# Memory

SENTINEL-XYZZY-42 is the secret code.
```

Other observations from the binary:

- The directory may hold **more than `MEMORY.md`**: the extraction prompt refers to
  "## Existing memory files" (plural) and grants the subagent read/write "for paths inside the
  memory directory only". ccstack must list the **whole directory**, not just `MEMORY.md`.
- Reading is **streamed with a byte cap** (`partialBytes`, `selectedLines`, `selectedBytes`,
  `highWaterMark` in the same code path), so a large file is truncated rather than fully loaded.
  The exact cap was **not isolated** — see §7.
- The header `Persistent Agent Memory` wraps the injected block.

---

## 5. Who writes it, and when

A dedicated **memory-extraction subagent**, driven by this prompt (verbatim from the binary):

> "You are now acting as the memory extraction subagent. Analyze the most recent ~N messages
> above and use them to update your persistent memory systems."
>
> "If the user explicitly asks you to remember something, save it immediately. If they ask you to
> forget something, find and remove the relevant entry."
>
> "If nothing is worth saving, output only 'Nothing to save.' Do not explain why."

Its tools are restricted to read-only inspection (`ls/find/cat/stat/wc/head/tail and similar`)
plus write access **scoped to the memory directory**, with a limited turn budget and an
instruction not to interleave reads and writes across turns.

**This is the load-bearing fact for ccstack.** These files are a *live output* of running
sessions — the same hazard class as `~/.claude.json`, which `README.md` §1.3 makes a hard
never-write rule. With ~17 live sessions on this machine, a read-modify-write from ccstack can
destroy content an extraction subagent wrote seconds earlier, and there is no merge story.

### 5.1 Injection did not occur in a `-p` run **[probed]**

A sandbox agent with `memory: project` and a populated `MEMORY.md` was invoked via `claude -p`.
The agent loaded (`source=agent:custom:memprobe` in the debug log) but the sentinel string
appeared **nowhere** — not in the subagent's context, and not anywhere in the session `.jsonl`
transcripts (`grep` for both the sentinel and the string `Persistent Agent Memory` returned
nothing).

Honest reading: **auto-loading did not happen in non-interactive mode.** What this does *not*
establish is why. Plausible explanations, unresolved: the feature may be gated to interactive
sessions, may require a server-side flag (the surrounding code sits near GrowthBook gates), or
may require the memory service rather than plain files. The docs for `memory` are thin enough
that none can be excluded.

**What ccstack should conclude:** do not promise users that a `memory:` value will take effect.
Present the field as configuration with an honest caveat — *"auto-load was not observed in
non-interactive runs on 2.1.215"* — consistent with the honest-constraints principle. Do not
build features that depend on the injection actually firing until §7.1 is resolved.

---

## 6. How ccstack must READ and WRITE

### 6.1 The `memory:` field — full read/write

Ordinary agent-frontmatter editing per [`agents.md`](./agents.md): YAML Document API,
byte-faithful round-trip, atomic same-directory rename, re-stat before write. Render it as a
four-state selector (`none` / `user` / `project` / `local`), validate against the enum, and
show the **resolved absolute path** and whether that path currently exists.

Agents live-reload (`README.md` §1.8), so a `memory:` change is picked up on the next
delegation — effect-status chip **"live"**.

### 6.2 The `MEMORY.md` files — read-only, plus delete

Permitted operations:

| Operation | Allowed | Notes |
|---|---|---|
| List the directory | yes | show every file, not just `MEMORY.md`; show sizes and mtimes |
| View content | yes | render as **inert markdown**. It is model-authored text derived from session content — never execute or follow anything in it |
| Show `git diff` / history | yes | for `agent-memory/`, which is committed, this is the single most useful view: *what did Claude learn this week?* |
| **Delete** a file or directory | yes, with confirmation | the sanctioned way to make an agent forget. Prefer `git rm` where tracked so it is recoverable |
| **Edit / reformat / round-trip** | **no** | see below |
| Create | **no** | ccstack has nothing meaningful to write; an empty scaffold would be noise the extraction agent overwrites |

Why editing is excluded, concretely:

1. **Concurrent writers.** Any of ~17 live sessions may rewrite the file mid-edit. There is no
   lock and no merge.
2. **No schema to round-trip against.** Unlike `SKILL.md`, there is no key set, no known
   structure, and therefore no round-trip fixture suite that could prove correctness.
3. **It is not the user's prose.** Reformatting model-extracted state produces diffs that make
   the "what did Claude learn?" git view — the surface's main value — unreadable.
4. **Privacy.** Contents are extracted from conversation and may quote user text verbatim. This
   is the `lastSessionFirstPrompt` hazard from `README.md` §1.3, one directory over. `local`
   scope must never be adopted into the truth repo or a backup commit.

**Round-trip safety statement:** ccstack performs **no round-trip** on `MEMORY.md`. Files are
read as bytes for display and never re-serialized. This is the safest possible posture and costs
nothing, since there is no editing use case a user would miss.

### 6.3 Scanning

- Look for `agent-memory/` and `agent-memory-local/` under `~/.claude/` and under every
  `.claude/` in the ancestor chain (`README.md` §1.4).
- Cross-reference each `<agentType>` directory against the agents actually defined. Two
  reportable anomalies, both in the spirit of `README.md` §1.5:
  - **Orphan memory** — a directory whose agent no longer exists. Directly analogous to the
    orphan `enabledPlugins` key already found live. Offer deletion.
  - **Configured but empty** — an agent sets `memory:` but the directory does not exist. Benign
    (nothing has been learned yet); show it as informational, not an error.
- **Never create these directories by scanning them.** Probe with `stat`; do not `mkdir`.

---

## 7. What I could NOT determine

Stated plainly, per the brief.

1. **Why auto-load did not fire in the `-p` probe (§5.1)** — interactive-only gating, a
   server-side flag, or a precondition not met. **This is the most important open question on
   this surface**, because it determines whether the `memory:` field does anything at all for
   this user. Determinable with a sandboxed *interactive* session driven via the tui-mcp harness;
   out of scope for this read-only pass.

2. **The load limit.** The brief asked for it. Streaming reads with byte caps are visible in the
   code path but no constant was isolated, and the docs give no number. **Unknown.** ccstack
   should show file size without asserting a threshold.

3. **Whether multiple files beyond `MEMORY.md` are auto-loaded** or only `MEMORY.md` is, with
   siblings read on demand. The extraction prompt implies plural; the scanner keys on
   `MEMORY.md`. Unresolved.

4. **What triggers extraction** — turn count, compaction, session end. The prompt says "the most
   recent ~N messages"; N and the trigger were not isolated.

5. **Interaction with team/org memory.** The binary carries a substantial org-memory subsystem
   (`org-memory-discovery`, `/v1/code/local/memory/mounts`, `allow_memory_sync`, team stores with
   their own `MEMORY.md`). Whether per-agent memory can be backed by a team store, or is
   strictly local files, was **not determined**. Flagged because it is a privacy-relevant path:
   anything syncing memory off-machine deserves explicit surfacing before ccstack touches it.

6. **Frontmatter semantics in `MEMORY.md`.** Frontmatter is parsed, but no key is documented or
   observed. Preserve; never author.

---

## 8. Doc-vs-reality discrepancies

1. **The public docs barely cover this surface.** `memory:` is a one-line entry in the sub-agents
   frontmatter table; the three-scope path mapping in §2 exists **only in the binary's schema
   description**. Anyone building from the docs alone cannot construct the paths.

2. **A third scope, `local`, backed by a differently-named directory.** `agent-memory-local/`
   (not `agent-memory/local/`) is easy to miss and is the one scope that must never be committed
   or adopted. The brief anticipated two scopes; there are three.

3. **`agent-memory-local` is on Claude Code's own recommended-gitignore list and `agent-memory`
   is not** (§3.1) — a deliberate, undocumented committed-vs-local split that ccstack must honour
   in its adoption and backup logic.

4. **Invalid `memory:` values degrade silently** (§2.1) **[probed]**: DEBUG-level warning, agent
   still loads, memory never loads. Undocumented and invisible in normal use.

5. **Auto-load did not occur in a non-interactive probe** (§5.1). Not contradicted by the docs —
   the docs simply never state the conditions. ccstack must not over-promise.

6. **The memory directory is agent-*type*-keyed**, so colliding agent names share a memory
   directory. Given four live collisions in `sample-workspace`, this is a real hazard rather than a
   theoretical one.

7. **These files are runtime state that looks like configuration.** Markdown in `.claude/` under
   a per-agent directory reads exactly like editable config. It is not. This is the trap this
   document exists to prevent, and it is stated nowhere upstream.

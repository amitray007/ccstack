# Agents

> Subagents Claude delegates to — one `.md` file, identity from frontmatter · **Editable config** · **live**

A subagent is a single `.md` file whose body becomes the agent's **entire system prompt** and whose
identity is its frontmatter `name` — the inverse of skills, and with the **opposite precedence order**.
This document reproduces the complete 18-field frontmatter contract, the memory model, the collision
semantics, and the (settings-based, not `skillOverrides`) disable mechanics inline; the exhaustive
binary-verified reference is [`../formats/agents.md`](../formats/agents.md).

## What it is

A subagent is **a single `.md` file**: YAML frontmatter + a markdown body that becomes the agent's
**entire system prompt** (subagents do not receive the Claude Code system prompt). Claude delegates to
it automatically based on `description` ("use proactively" encourages it), or it is @-mentioned.
Identity comes **only from the frontmatter `name`** at user/project scope — the filename and any
subdirectory path are irrelevant. Corpus on this machine: **76 agent files** in real load paths — 1
personal, 26 project across 4 repos, 49 plugin-provided.

## Where it lives

| Priority | Location | Scope | Identity | Recursive? |
|---:|---|---|---|---|
| 1 (highest) | `<managed-dir>/.claude/agents/` | organization | `name` | yes |
| 2 | `--agents '<json>'` CLI flag | session only, not on disk | JSON object key | n/a |
| 3 | `.claude/agents/**/*.md` | current project | `name` | yes |
| 4 | `~/.claude/agents/**/*.md` | all your projects | `name` | yes |
| 5 (lowest) | `<plugin>/agents/**/*.md` | where the plugin is enabled | `<plugin>:<subfolder>:<name>` | yes |

**Precedence is the opposite of skills** — project (3) beats personal (4); skills say "personal
overrides project". ccstack needs two distinct resolvers and must show provenance ("this definition
wins, from `<abs path>`") rather than assert a rule. At user/project scope the subfolder does **not**
affect identity (`agents/review/security.md` and `agents/security.md` both register as their `name`);
in a **plugin** the subfolder **does** become part of the scoped id. Across *nested project* dirs the
definition **closest to the working directory** wins (≥2.1.178).

**Live reload** (`../formats/agents.md` §1.3): Claude Code watches `~/.claude/agents/` and
`.claude/agents/`; edits are picked up within seconds and the **next delegation** uses the new
definition — no restart, no `/reload-plugins`. Two exceptions: the watcher covers only directories
that **existed at session start** (a scope's first `agents/` dir needs a restart), and
`--disable-slash-commands` sessions don't watch at all. **This corrects the summary sheet
(`cc-surface-facts.md` §8)**, which omits that agents live-reload.

## Configuration

Only `name` and `description` are required; there are **18 documented fields**. "Plugin-safe?" marks
whether the field is honoured when the agent is loaded from a plugin (three are silently dropped):

| Field | Type | Default | Semantics | Plugin-safe? |
|---|---|---|---|:--:|
| `name` | string | — (**required**) | Unique id, lowercase+hyphens. **Filename need not match.** Hooks receive it as `agent_type` | yes |
| `description` | string | — (**required**) | When to delegate; drives automatic delegation | yes |
| `tools` | string \| list | inherit all | Allowlist; *[binary]* "Replaces the default set." If **no** entry resolves to a real tool the agent **fails to launch** (≥2.1.208) | yes |
| `disallowedTools` | string \| list | — | Denylist, applied **before** `tools`. *[binary]* "Ignored if `tools` is set" — contradicts public docs (§Honest constraints) | yes |
| `model` | string | `inherit` | `haiku`\|`sonnet`\|`opus`\|`fable`\|full id\|`inherit` | yes |
| `permissionMode` | enum | inherits | `default`\|`acceptEdits`\|`auto`\|`dontAsk`\|`bypassPermissions`\|`plan`\|`manual` | **no — ignored** |
| `maxTurns` | int | — | Max agentic turns | yes |
| `skills` | list | — | Skills **preloaded in full** at startup. Cannot preload a `disable-model-invocation: true` skill; missing/disabled entries skipped | yes |
| `mcpServers` | list | — | A configured server name, or an inline `.mcp.json`-schema definition (connects at start, disconnects at finish) | **no — ignored** |
| `hooks` | object | — | Lifecycle hooks scoped to this agent. `Stop` auto-converts to `SubagentStop` | **no — ignored** |
| `memory` | enum | — | `user`\|`project`\|`local` — a persistent directory (§Memory) | yes |
| `background` | bool | Claude decides | `true` ⇒ always background. Since 2.1.198 background is the default anyway | yes |
| `effort` | string \| int | inherits | `low`\|`medium`\|`high`\|`xhigh`\|`max`; *[binary]* "or an integer" | yes |
| `isolation` | enum | — | `worktree` ⇒ temp git worktree off the **default branch**; auto-cleaned. Only valid value | yes |
| `color` | enum | — | `red`\|`blue`\|`green`\|`yellow`\|`purple`\|`orange`\|`pink`\|`cyan`. Display only | yes |
| `initialPrompt` | string | — | Auto-submitted first turn **only when the agent is the main session** (`--agent`); *[binary]* "Not read when spawned as a subagent" | yes |
| `prompt` | string | — | **`--agents` JSON only** — the body equivalent; never in a `.md` file | n/a |

**Frequency across all 76 files** (`../formats/agents.md` §3): `name` 76, `description` 76, `model`
**76 (100%)**, `tools` 62 (comma-string form dominates; one plugin uses `tools: "*"`), `color` 23 —
and **zero** occurrences of the other 11 fields. The agent corpus has **no undocumented or junk keys
at all** (unlike skills, where ~⅓ of in-the-wild keys are inert), so the editor can be strict and
opinionated: show the 5 used fields, put the rest behind "Advanced". Only one file uses a block-scalar
value; the rest are simple one-line scalars.

**Tool-field syntax** beyond plain names: `mcp__<server>` / `mcp__<server>__*` grant/remove a
server's tools; `mcp__*` in `disallowedTools` removes all MCP tools; `Agent(worker, researcher)` is a
spawnable-subagent allowlist **only when the agent runs as `--agent` main thread** (ignored in a
subagent definition, where bare `Agent` merely permits nesting and omitting it blocks nesting);
`Task(...)` still parses as an alias for `Agent(...)`. Tools **never** available to a subagent
regardless of `tools`: `AskUserQuestion`, `EnterPlanMode`, `ScheduleWakeup`, `WaitForMcpServers`,
`ExitPlanMode` (unless `permissionMode: plan`).

Real example (dominant idiom — `model: inherit` + explicit `tools`; note the **blank line before the
closing fence**, which must round-trip byte-for-byte):
```yaml
# …/compound-engineering/3.13.1/agents/ce-correctness-reviewer.md
---
name: ce-correctness-reviewer
description: Always-on code-review persona. Reviews code for logic errors, edge cases, …
model: inherit
tools: Read, Grep, Glob, Bash, Write
color: blue

---
# Correctness Reviewer
You are a logic and behavioral correctness expert who reads code by mentally executing it...
```

## Memory

`memory: user|project|local` gives the agent a persistent directory that survives across
conversations:

| Scope | Directory | Use when |
|---|---|---|
| `user` | `~/.claude/agent-memory/<name>/` | learnings apply across all projects |
| `project` | `.claude/agent-memory/<name>/` | project-specific, shareable via VCS (docs' default) |
| `local` | `.claude/agent-memory-local/<name>/` | project-specific, not checked in |

When enabled: the system prompt gains read/write instructions for the directory, plus the **first 200
lines or 25 KB of `MEMORY.md`** (whichever comes first); and **`Read`, `Write`, and `Edit` are
automatically enabled** so the agent can manage its memory — **silently widening a `tools` allowlist**
(an agent declared `tools: Read, Grep` + `memory: project` effectively also has `Write`/`Edit`). The
directory is keyed on the agent **`name`**, so the §Honest-constraints name collisions also mean
**shared memory directories**. No `agent-memory/` exists on this machine yet — ccstack will be
creating these paths. In the scanner these surface as the `agent-memory` `SurfaceKind`, tier
**RuntimeClaudeWritten** — display only, never authored by ccstack.

## How the data is structured and exposed

The scanner discovers agents today; the read model, the deny-based toggle, and the API route are all
still unbuilt — so the structure below is "what exists on the read path plus the shapes the write
path will reuse."

### The scanner (TypeScript)

`app/server/src/core/scanner.ts` discovers agents with a **recursive** walk, producing a generic
`Surface<"agent">`. Note it keys the surface `identity` on the **file basename**, which is a
placeholder — a real agent read model must re-key on the frontmatter `name`:
```ts
function scanAgents(agentsDir: string, scope: ScopeName): Surface[] {
  if (!isDir(agentsDir)) return [];
  const surfaces: Surface[] = [];
  function walk(dir: string) {
    for (const entry of safeReaddir(dir)) {
      const full = join(dir, entry);
      if (isDir(full)) walk(full);
      else if (entry.endsWith(".md")) surfaces.push(makeFileSurface("agent", full, scope, basename(entry, ".md")));
    }
  }
  walk(agentsDir);
  return surfaces;
}
```
`scan()` calls it for user (`join(userDir, "agents")`) and project (`join(projClaudeDir, "agents")`).
**Every `.md` is treated as an agent** — there is no `SKILL.md` sentinel — so a stray `README.md` in
`agents/` parses as an agent and, lacking `name`/`description`, should be surfaced as invalid, not
skipped. The shared `frontmatter.ts` parser (verbatim binary regex, `yaml` Document API) preserves the
blank-line-before-fence, block scalars with embedded XML, double-quoted vs bare scalars, and trailing
tabs byte-for-byte.

### The read model, write path, and API surface

`core/agents.ts` and `/api/agents` provide the read model, frontmatter view, source grouping,
collision detection, and content reads. State routes write the recommended `permissions.deny`
entry through reviewed diff/apply, while content routes edit user/project agent definitions
byte-faithfully. The effective-config engine governs the deny toggle:
`permissions.deny` is an **array-concat-dedupe** key
(`effective-config.ts`'s `ARRAY_CONCAT_DEDUPE_KEYS`), so entries **merge across scopes** — a deny added
at a higher scope cannot be un-denied at a lower one, and the toggle must be disabled with an
explanation when the deny originates from a scope the user isn't editing.

Disable-lever inventory (`../formats/agents.md` §8, best first): `permissions.deny: ["Agent(<name>)"]`
(recommended) · `--disallowedTools "Agent(<name>)"` (session) · `permissions.deny: ["Agent"]` (all
delegation) · `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` (built-in Explore/Plan) ·
`CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS=1` (all built-ins; SDK) · disable the owning plugin (only
lever for plugin agents, all-or-nothing) · move the file (destructive fallback).

## How ccstack handles it

- **Tier:** Editable config. In the type model (`surface.ts`) agents are the `agent` `SurfaceKind`,
  pinned `SURFACE_TIER.agent = "EditableConfig"`. (Their *memory* is a separate `agent-memory` kind,
  `RuntimeClaudeWritten` — display only.)
- **Effect timing:** **live** — agents live-reload; the next delegation uses the new definition.
- **Toggle:** **there is no `agentOverrides`** (confirmed: no such key in the 2.1.215 binary). Disable
  via **`permissions.deny: ["Agent(<name>)"]`** — clean, reversible, per-scope, 2-state (works for
  built-ins too: `Agent(Explore)`). A user can also **override** a plugin agent by defining a
  same-named one at project/personal scope (project > personal > plugin).
- **Reads:** recursive `**/*.md` discovery re-keys on frontmatter `name`, reports invalid files, and
  detects duplicate invocation names without guessing a winner. Effective tool widening remains
  future work.
- **Writes:** content edits, deny-state changes, creation, and deletion use the reviewed
  diff/apply engine. Creation validates required frontmatter and blocks duplicate invocation
  names at preview and apply time. Deletion is limited to discovered, non-plugin, non-symlink
  files inside the active scope's agents directory. Rename remains deferred because identity
  references need a cross-scope audit before changing.

## Honest constraints

- **4 real name collisions are live** in `~/code/projects/sample-workspace/.claude/agents/` — `report-validator`,
  `report-generator`, `github-agent`, `slack-agent` each exist in both the `oncall/` and `rm/`
  subfolders, are **genuinely different agents**, and **only one of each pair loads, chosen by
  filesystem read order** (undefined behaviour). Example, confirmed on disk:
  ```yaml
  # sample-workspace/.claude/agents/oncall/report-validator.md
  name: report-validator
  description: "Validate report format compliance and fix issues"
  # sample-workspace/.claude/agents/rm/report-validator.md
  name: report-validator
  description: "Validate RM report format compliance and fix issues"   # different agent, same name
  ```
  ccstack **reports the ambiguity and never guesses a winner**; a duplicate-name detector is the
  highest-value agent-screen feature (catches a bug invisible from the CLI; `/doctor` only added
  same-directory detection in 2.1.205). Collisions also imply **shared `agent-memory/<name>/`
  directories** — a second, silent hazard.
- **`memory` silently grants `Read`/`Write`/`Edit`**, overriding a narrower `tools` allowlist — compute
  and display the *effective* tool list, not the declared one.
- **Plugin agents silently drop `hooks`, `mcpServers`, and `permissionMode`** with no warning. Render
  them struck-through on plugin-scoped agents; "Adopt into truth repo" is what *activates* them — a
  real behavioural change worth naming in the confirmation dialog.
- **`disallowedTools` semantics conflict between docs and binary** — public docs say it is applied
  first then `tools` resolves against the remainder; the binary says "Ignored if `tools` is set". No
  corpus file sets both, so it is untested. **Do not compute an "effective tools" list from both
  fields** until verified — show the declared fields plus a warning.
- **Renaming is a two-part operation** — because identity is the `name` field, "rename" means editing
  frontmatter, *not* renaming the file, and it breaks `Agent(<name>)` permission rules,
  `permissions.deny` entries, `SubagentStart`/`SubagentStop` hook matchers, `skills`/`agent` references
  elsewhere, `--agent` flags, and the `agent-memory/<name>/` directory. **Grep for the old name across
  all config scopes before allowing a rename.**
- **`permissions.deny` is an array that merges across scopes** (concat+dedupe), and one deny entry
  silently covers **both** colliding agents; denying does not remove an agent from the @-mention
  typeahead — it fails at invocation.
- **`claude agents --json` lists running *sessions*, not agent definitions** (`pid`, `cwd`, `kind`,
  `startedAt`, `sessionId`, `name`, `status`) — useless for the agent list, but useful for the "needs
  a new session" chip. Enumerate definitions from the filesystem.
- **`/agents` no longer creates agents** (the interactive wizard was removed in 2.1.198; it prints a
  reminder) — so ccstack's agent editor fills a gap Anthropic actively vacated.
- **`initialPrompt` is inert for subagents** (fires only when the agent is the main session), and an
  official Anthropic plugin's agent text still references the old `Task` tool name — treat plugin-cache
  content as untrusted-by-staleness as well as read-only.

## Build status

**Built as a scoped inventory, lifecycle control, state control, and editor.** `core/agents.ts`,
`core/agent-crud.ts`, `/api/agents`, and
the Agents screen discover personal, project, and plugin agents; parse frontmatter; group by
source; and report invalid files and duplicate invocation names without guessing which file wins.
Editable user/project agents support reviewed creation, content changes, deletion, and individual
or source-level state changes. Plugin agents remain cache-owned and follow whole-plugin enablement.

Still pending: rename with reference analysis and the effective-tools/memory-widening preview.

## Source

`../formats/agents.md` (§1 locations/inverse precedence/live-reload, §1.2 the four live collisions, §2
the 18-field schema, §4 memory + tool-widening, §6 read pitfalls, §8 the `permissions.deny` toggle,
§10 doc-vs-reality). Code: `app/server/src/core/{scanner,surface,frontmatter,effective-config}.ts`.
Decision D7 (collision detector → Audit).

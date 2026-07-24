# Format reference — Subagents (`agents/*.md`)

> Validated against **Claude Code 2.1.215**. Corpus: **76 agent `.md` files** in real load paths on
> this machine — 1 personal, 26 project (across 4 repos), 49 plugin-provided. Schema cross-checked
> against internal descriptions extracted from the compiled 2.1.215 executable with `strings -a`.
> Where docs and reality disagree, reality wins — see [§10 Doc-vs-reality](#10-doc-vs-reality-discrepancies).
>
> Primary sources: <https://code.claude.com/docs/en/sub-agents> ·
> <https://code.claude.com/docs/en/plugins-reference#agents> ·
> <https://code.claude.com/docs/en/agent-teams>

---

## 1. Canonical locations and precedence

A subagent is **a single `.md` file**: YAML frontmatter + a markdown body that becomes the agent's
**entire system prompt** (subagents do not receive the Claude Code system prompt).

Unlike skills, **identity comes only from the frontmatter `name` field** — the filename and any
subdirectory path are irrelevant at user/project scope. This is the inverse of skills and is the
most important structural difference for ccstack.

| Priority | Location | Scope | Identity |
|---:|---|---|---|
| 1 (highest) | `.claude/agents/` inside the managed-settings dir | organization | `name` |
| 2 | `--agents '<json>'` CLI flag | session only, not on disk | JSON object key |
| 3 | `.claude/agents/**/*.md` | current project | `name` |
| 4 | `~/.claude/agents/**/*.md` | all your projects | `name` |
| 5 (lowest) | `<plugin>/agents/**/*.md` | where the plugin is enabled | `<plugin>:<name>`, subfolders included |

**Note the precedence is the opposite of skills.** Skills: managed > **personal > project**.
Agents: managed > CLI > **project > personal** > plugin. ccstack needs two distinct resolvers; see
[§10](#10-doc-vs-reality-discrepancies) item 1.

### 1.1 Recursive scan and subfolder semantics

`.claude/agents/` and `~/.claude/agents/` are scanned **recursively**. At these scopes the
subdirectory path **does not affect identity** — `agents/review/security.md` and
`agents/security.md` both register as whatever their `name` field says.

Plugin `agents/` directories are also scanned recursively, but there the subfolder **does** become
part of the scoped identifier: `agents/review/security.md` in plugin `my-plugin` registers as
`my-plugin:review:security`. (No plugin on this machine uses subfolders — all 49 plugin agents are
flat.)

### 1.2 Name collisions — undefined behaviour, and it is live in this user's repos

Docs: *"if two files under the same `.claude/agents/` directory, including its subfolders, declare
the same name, Claude Code loads only one of them, chosen by **filesystem read order rather than a
documented precedence**."*

**This is not hypothetical here.** `~/code/projects/sample-workspace/.claude/agents/` contains four colliding
name pairs across its `oncall/` and `rm/` subfolders:

| `name` | File A | File B |
|---|---|---|
| `report-validator` | `sample-workspace/.claude/agents/oncall/report-validator.md` | `sample-workspace/.claude/agents/rm/report-validator.md` |
| `report-generator` | `sample-workspace/.claude/agents/oncall/report-generator.md` | `sample-workspace/.claude/agents/rm/report-generator.md` |
| `github-agent` | `sample-workspace/.claude/agents/oncall/github-agent.md` | `sample-workspace/.claude/agents/rm/github-agent.md` |
| `slack-agent` | `sample-workspace/.claude/agents/oncall/slack-agent.md` | `sample-workspace/.claude/agents/rm/slack-agent.md` |

These are genuinely different agents — `rm/report-validator` validates *"RM report format"*, the
`oncall/` one validates generic *"report format"* — and **only one of each pair ever loads**, chosen
non-deterministically. The user is almost certainly unaware.

**This is a marquee feature for ccstack.** A "duplicate agent name" detector across each scope tree
is high-value, catches a real live bug in the user's own setup, and is impossible to see from the
CLI. `/doctor` reports same-directory duplicates as of 2.1.205, but the UI should make it obvious
and offer a rename. Note ccstack **cannot** predict which one wins — do not guess; report the
ambiguity honestly.

Across *nested project directories* (as opposed to same-directory), the rule is defined: the
definition **closest to the working directory** wins (≥2.1.178).

### 1.3 Live reload

Claude Code watches `~/.claude/agents/` and `.claude/agents/`; edits are picked up within seconds
and the **next delegation** uses the new definition. No restart, no `/reload-plugins`. Two
exceptions:

- The watcher only covers directories that **existed at session start** — creating a scope's first
  `agents/` directory needs a restart.
- Sessions started with `--disable-slash-commands` don't watch these directories at all.

**This corrects `cc-surface-facts.md` §8**, which does not list agents as live-reloading. Agent
edits are live; the ccstack effect-status chip should say so.

---

## 2. Frontmatter — documented fields

Only `name` and `description` are required. Per
<https://code.claude.com/docs/en/sub-agents#supported-frontmatter-fields>, with internal 2.1.215
schema strings quoted as *[binary]* where sharper.

| Field | Type | Default | Semantics | Plugin-safe? |
|---|---|---|---|---|
| `name` | string | — (**required**) | Unique ID, lowercase + hyphens. **The filename need not match.** Hooks receive it as `agent_type` | yes |
| `description` | string | — (**required**) | When Claude should delegate. Drives automatic delegation; "use proactively" encourages it | yes |
| `tools` | string \| list | inherit all | Allowlist. *[binary]* "Replaces the default set." If **no** entry resolves to a real tool, the agent **fails to launch** with an error naming the entries (≥2.1.208; before that it launched tool-less) | yes |
| `disallowedTools` | string \| list | — | Denylist, applied **before** `tools`. A tool in both is removed. *[binary]* "Ignored if `tools` is set" — contradicts the public docs, see [§10](#10-doc-vs-reality-discrepancies) item 4 | yes |
| `model` | string | `inherit` | `haiku`\|`sonnet`\|`opus`\|`fable`\|full ID (`claude-opus-4-8`)\|`inherit` | yes |
| `permissionMode` | enum | inherits | `default`\|`acceptEdits`\|`auto`\|`dontAsk`\|`bypassPermissions`\|`plan`\|`manual` (alias for `default`, ≥2.1.200) | **no — ignored** |
| `maxTurns` | int | — | Max agentic turns before the agent stops | yes |
| `skills` | list | — | Skills **preloaded in full** at startup (not just descriptions). Cannot preload a skill with `disable-model-invocation: true`; missing/disabled entries are skipped with a debug warning | yes |
| `mcpServers` | list | — | Either a string naming an already-configured server, or an inline definition using `.mcp.json` schema (`stdio`/`http`/`sse`/`ws`). Inline servers connect at agent start, disconnect at finish | **no — ignored** |
| `hooks` | object | — | Lifecycle hooks scoped to this agent. `Stop` is auto-converted to `SubagentStop` when run as a subagent | **no — ignored** |
| `memory` | enum | — | `user`\|`project`\|`local`. See [§4](#4-memory) | yes |
| `background` | bool | Claude decides | `true` ⇒ always run as a background task. As of 2.1.198 background is the default anyway | yes |
| `effort` | string \| int | inherits | `low`\|`medium`\|`high`\|`xhigh`\|`max`. *[binary]* "or an integer" | yes |
| `isolation` | enum | — | `worktree` ⇒ temporary git worktree branched from the **default branch**, not the parent's HEAD; auto-cleaned if unchanged. Only valid value | yes |
| `color` | enum | — | `red`\|`blue`\|`green`\|`yellow`\|`purple`\|`orange`\|`pink`\|`cyan`. Display only | yes |
| `initialPrompt` | string | — | Auto-submitted first user turn **only when the agent runs as the main session** (`--agent` / the `agent` setting). *[binary]* "Not read when spawned as a subagent." Skills and commands in it are processed | yes |
| `prompt` | string | — | **`--agents` JSON only** — the equivalent of the markdown body. Never appears in a `.md` file | n/a |

### 2.1 Plugin agents drop three fields — silently

`hooks`, `mcpServers`, and `permissionMode` are **ignored** when an agent is loaded from a plugin,
for security reasons. There is no warning. ccstack must render these three as **struck-through /
inactive** on any plugin-scoped agent, and its "Adopt into truth repo" action becomes materially
meaningful: copying the file to `~/.claude/agents/` is what *activates* those fields.

### 2.2 Tool-field syntax beyond plain names

- MCP server patterns: `mcp__<server>` or `mcp__<server>__*` grants/removes every tool from that
  server. In `disallowedTools`, `mcp__*` removes all MCP tools from all servers.
- `Agent(worker, researcher)` in `tools` is an allowlist of spawnable subagent types — but **only
  when the agent runs as the main thread via `--agent`**. In a subagent definition the parenthesised
  list is ignored; bare `Agent` merely permits nesting. Omitting `Agent` entirely blocks nesting.
- `Task(...)` still parses as an alias for `Agent(...)` (renamed in 2.1.63).

### 2.3 Tools unavailable to subagents regardless of `tools`

`AskUserQuestion`, `EnterPlanMode`, `ScheduleWakeup`, `WaitForMcpServers`, and `ExitPlanMode`
(unless `permissionMode: plan`). Listing them is not an error but has no effect — worth a UI hint,
since `AskUserQuestion` appears in `allowed-tools` lists throughout the local skill corpus and users
will copy the habit across to agents.

---

## 3. Frontmatter — observed in the wild

Frequency across all **76 agent files** in real load paths:

| Key | Count | Status |
|---|---:|---|
| `name` | 76 | documented — 100% |
| `description` | 76 | documented — 100% |
| `model` | 76 | documented — **100%**, notably higher adoption than in skills. Values: `inherit`, `sonnet`, `haiku`, `opus`, `fable` |
| `tools` | 62 | documented. Comma-separated string form dominates; one plugin uses `tools: "*"` |
| `color` | 23 | documented |

**Zero occurrences** of `disallowedTools`, `permissionMode`, `maxTurns`, `skills`, `mcpServers`,
`hooks`, `memory`, `background`, `effort`, `isolation`, `initialPrompt`.

Two conclusions for ccstack:

1. **The agent format is clean.** Unlike skills — where ~⅓ of in-the-wild keys are inert
   third-party conventions — the agent corpus contains **no undocumented or junk keys at all**. The
   frontmatter-as-form editor can be much more opinionated here: a fixed, fully-known field set.
2. **11 of 18 documented fields are entirely unused on this machine.** The quick-edit panel should
   show the 5 used fields prominently and put the rest behind "Advanced", rather than rendering an
   18-row form that is 60% empty.

Only **one** file in the whole corpus uses a block scalar (`code-simplifier.md`, §5.2), versus 62%
of skills — so agent YAML is dominated by simple one-line scalars.

---

## 4. Memory

`memory: user|project|local` gives the agent a persistent directory that survives across
conversations.

| Scope | Directory | Use when |
|---|---|---|
| `user` | `~/.claude/agent-memory/<name-of-agent>/` | learnings apply across all projects |
| `project` | `.claude/agent-memory/<name-of-agent>/` | project-specific, shareable via VCS (**docs' recommended default**) |
| `local` | `.claude/agent-memory-local/<name-of-agent>/` | project-specific, not checked in |

When enabled:

- The system prompt gains read/write instructions for the directory.
- It also gains the **first 200 lines or 25 KB of `MEMORY.md`** (whichever comes first), plus an
  instruction to curate it beyond that.
- **`Read`, `Write`, and `Edit` are automatically enabled** so the agent can manage its memory —
  this silently widens a `tools` allowlist. An agent declared `tools: Read, Grep` plus
  `memory: project` effectively has `Write` and `Edit` too. **ccstack must surface this**, since it
  contradicts the tool restriction the user believes they configured.

Note the directory is keyed on the **agent `name`**, so the §1.2 duplicate-name collisions also mean
**shared memory directories** between agents the user thinks are separate.

No `agent-memory` directory exists on this machine yet (no agent sets `memory`), so ccstack will be
creating these paths. `agent-memory` is confirmed present in the 2.1.215 binary.

---

## 5. Real harvested examples

### 5.1 Example A — the common shape, plus a round-trip trap

`/Users/example/.claude/plugins/cache/compound-engineering-plugin/compound-engineering/3.13.1/agents/ce-correctness-reviewer.md`

```yaml
---
name: ce-correctness-reviewer
description: Always-on code-review persona. Reviews code for logic errors, edge cases, state management bugs, error propagation failures, and intent-vs-implementation mismatches.
model: inherit
tools: Read, Grep, Glob, Bash, Write
color: blue

---

# Correctness Reviewer

You are a logic and behavioral correctness expert who reads code by mentally executing it...
```

The trap: there is a **blank line between `color: blue` and the closing `---`**. Claude Code's
frontmatter regex tolerates it. A YAML round-trip that drops the blank line produces a spurious diff
on a file ccstack should not be touching at all (it's plugin-cache). ccstack must preserve it
byte-for-byte — and this file is a good golden-fixture candidate.

`model: inherit` with an explicit `tools` allowlist is the dominant idiom in this corpus.

### 5.2 Example B — the gnarly one: multi-paragraph block-scalar description with embedded XML

`/Users/example/.claude/plugins/cache/claude-plugins-official/pr-review-toolkit/unknown/agents/code-simplifier.md`

(Note the literal `unknown` version segment — `pr-review-toolkit` and `frontend-design` are both
cached under `unknown/` because their `plugin.json` omits `version`. ccstack's cache-path parser
must not assume a semver segment.)

```yaml
---
name: code-simplifier
description: |
  Use this agent when code has been written or modified and needs to be simplified for clarity, consistency, and maintainability while preserving all functionality. This agent should be triggered automatically after completing a coding task or writing a logical chunk of code. It simplifies code by following project best practices while retaining all functionality. The agent focuses only on recently modified code unless instructed otherwise.

  Examples:

  <example>
  Context: The assistant has just implemented a new feature that adds user authentication to an API endpoint.
  user: "Please add authentication to the /api/users endpoint"
  assistant: "I've implemented the authentication for the /api/users endpoint. Here's the code:"
  <function call omitted for brevity>
  <commentary>
  Since a logical chunk of code has been written (authentication feature), use the Task tool to launch the code-simplifier agent to improve the code's clarity and maintainability while preserving functionality.
  </commentary>
  assistant: "Now let me use the code-simplifier agent to refine this implementation for better clarity and maintainability"
  </example>
  ...
---
```

Everything hostile to naive handling in one field:

- A `|` block scalar spanning **~30 lines with blank lines inside it** — blank lines are part of the
  value and must survive.
- **Embedded XML-ish tags** (`<example>`, `<commentary>`) and unescaped quotes inside the YAML
  value. Any HTML-sanitising render path will eat them.
- Colons inside the text (`Context:`, `user:`) that a line-based parser will mistake for keys —
  which is exactly why the naive scanner used to build this reference initially over-counted keys.
- Mentions the **`Task` tool by its old name** — renamed to `Agent` in 2.1.63. Still functional as
  an alias, but a signal of doc rot inside an official Anthropic plugin.

For ccstack: the quick-edit panel must render `description` in a **multi-line textarea preserving
newlines**, never a single-line input, and never HTML-escape into the stored value.

### 5.3 Example C — the live collision (see §1.2)

Two files, same `name`, same scope tree, only one ever loads:

```yaml
# ~/code/projects/sample-workspace/.claude/agents/rm/report-validator.md
---
name: report-validator
description: "Validate RM report format compliance and fix issues"
tools: Read, Edit, TodoWrite
model: haiku
---
```

```yaml
# ~/code/projects/sample-workspace/.claude/agents/oncall/report-validator.md
---
name: report-validator
description: "Validate report format compliance and fix issues"
tools: Read, Edit, TodoWrite
model: haiku
---
```

Also note the **double-quoted** `description` here versus bare scalars elsewhere — another style
that must round-trip unchanged.

---

## 6. How ccstack must READ an agent

**Parse strategy.** Same frontmatter regexes as skills (recovered verbatim from the 2.1.215
binary):

```
^---\s*\n([\s\S]*?)---\s*\n?
^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)
```

CRLF-tolerant, trailing-tab-tolerant, and tolerant of a blank line before the closing fence (§5.1).
Feed the captured block to a real YAML parser.

**Scan strategy — differs from skills in three ways:**

1. **Recursive**, not one-level. Glob `**/*.md` under each `agents/` root. (`sample-workspace` nests three
   levels: `dev/`, `oncall/`, `rm/`.)
2. **Every `.md` file is an agent** — there is no `SKILL.md` sentinel filename. A stray README.md in
   `agents/` will be parsed as an agent. Files without frontmatter, or with no `name`, should be
   surfaced as invalid rather than silently skipped.
3. **Identity is `name`, not the path.** Build the index keyed on `name`; the path is metadata.
   For plugin agents the key is `<plugin>:<subfolder-path>:<name>`.

**Pitfalls:**

| Pitfall | Reality here | Requirement |
|---|---|---|
| Duplicate `name` in a scope tree | **4 live pairs in `sample-workspace`** | detect and report per scope; do **not** guess the winner (filesystem read order) |
| `name` ≠ filename | documented as fine; near-universal in `sample-workspace` (`oncall/slack-agent.md` → `slack-agent` is fine, but nothing enforces it) | key on `name`, display the path |
| Missing `name` or `description` | both are **required**, unlike skills where all fields are optional | hard-validate; an agent without them will not load |
| Blank line before closing `---` | 1 live case | tolerate and preserve |
| Block scalar with blank lines + XML | 1 live case | preserve exactly; no HTML escaping |
| Double-quoted vs bare scalars | both live | preserve the quoting style |
| Trailing whitespace in values | `tldraw-offline.md`'s description ends with a literal tab | preserve; do not trim |
| `memory` widens the tool set | none live yet | compute and display the *effective* tool list, not the declared one |
| Plugin-ignored fields | none live yet | mark `hooks`/`mcpServers`/`permissionMode` inactive on plugin agents |
| CRLF / BOM | 0 locally | detect and preserve line endings; UTF-8 without BOM |

**`claude agents --json` does NOT enumerate agent definitions.** Verified: it returns **running
Claude Code sessions** (`pid`, `cwd`, `kind`, `startedAt`, `sessionId`, `name`, `status`). It is
useless for building the agent list — but it *is* useful for the "needs a new session" effect-status
UI, since it tells ccstack exactly which sessions are live and would need restarting. Enumerate
definitions from the filesystem.

---

## 7. How ccstack must WRITE an agent

The rules from `docs/formats/skills.md` §8 apply unchanged; the agent-specific points:

- **Round-trip via `yaml.parseDocument`**, not `parse`/`stringify`. Golden-fixture test: all 76
  corpus files must re-stringify byte-identically. Files that fail open read-only with a raw editor.
- **Never reformat the body.** It is the agent's entire system prompt; whitespace and markdown
  structure are semantically load-bearing in a way that ordinary prose is not.
- **Renaming is a two-part operation.** Because identity is the `name` field, "rename an agent"
  means editing frontmatter, *not* renaming the file — and it breaks: `Agent(<name>)` permission
  rules, `permissions.deny: ["Agent(<name>)"]`, `SubagentStart`/`SubagentStop` hook matchers,
  `skills`/`agent` frontmatter references elsewhere, `--agent` flags, the `agent` setting, and the
  `agent-memory/<name>/` directory. **ccstack must grep for the old name across all config scopes
  before allowing a rename**, in the spirit of the operating manual's "grep for callers first" rule.
  Optionally offer to move the memory directory alongside.
- **Atomic write**: temp file in the same directory → `fsync` → `rename`, preserving mode bits.
  Re-stat before writing and prompt on mtime/size drift — the watcher means concurrent edits are
  live and a partial write is immediately visible to every running session.
- **Plugin-cache agents are read-only.** Everything under
  `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/agents/` is overwritten on
  `claude plugin update`. Offer only "Adopt into truth repo" — which additionally *activates*
  `hooks`/`mcpServers`/`permissionMode` (§2.1), a genuine behavioural change worth naming in the
  confirmation dialog.

---

## 8. Enable/disable mechanics

**There is no `agentOverrides` analogue to `skillOverrides`.** Confirmed: no such key in the 2.1.215
binary. The available levers, best first:

| Lever | Scope | Reversible | Notes |
|---|---|---|---|
| `permissions.deny: ["Agent(<name>)"]` | any settings scope | yes, cleanly | **The recommended primitive.** Works for built-in and custom agents alike (`Agent(Explore)`, `Agent(my-custom-agent)`). Non-destructive, per-scope, no file mutation |
| `--disallowedTools "Agent(<name>)"` | session | yes | CLI equivalent |
| `permissions.deny: ["Agent"]` | any settings scope | yes | blocks **all** delegation |
| `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` | env | yes | removes only built-in `Explore` and `Plan` (≥2.1.198) |
| `CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS=1` | env | yes | removes all built-ins; headless/SDK only |
| Disable the owning plugin | `enabledPlugins` | yes | the only lever for plugin agents, and it is all-or-nothing |
| Move the file out of `agents/` | filesystem | manual | destructive-ish fallback |

**So the answer differs by surface, and ccstack's Skills and Agents screens need different toggle
implementations:**

- **Skills** → write `skillOverrides` (4-state, per-scope, native `/skills` UI parity).
- **Agents** → write `permissions.deny: ["Agent(<name>)"]` (2-state, per-scope).

Both are settings-file writes rather than file moves, which is good: reversible, git-diffable, and
consistent with the truth-repo/materializer architecture.

Caveats for the `Agent(<name>)` approach:

- `permissions.deny` is an **array**, and arrays **merge across settings scopes** (concat + dedupe)
  rather than override. A deny added at user scope cannot be un-denied at project scope. ccstack's
  effective-config view must show *which scope* contributed each deny entry, and the toggle must be
  disabled (with an explanation) when the deny originates from a higher scope the user isn't editing.
- The name in `Agent(<name>)` is the frontmatter `name`. With the §1.2 duplicates, one deny entry
  silently covers **both** colliding agents.
- Denying an agent does not remove it from the @-mention typeahead; it fails at invocation.

**Overriding rather than disabling:** because project > personal > plugin, a user can shadow an
unwanted plugin agent by defining a same-named agent at project or personal scope. The docs call
this out explicitly for the built-in `Explore` (define `~/.claude/agents/Explore.md` with
`model: haiku` to force cheap exploration). This is a genuinely useful ccstack action —
**"Override this agent locally"** — that has no CLI equivalent.

---

## 9. Version caveats (2.1.215 baseline)

| Feature | Requires | Status |
|---|---|---|
| Nested subagents (depth limit 5, fixed) | 2.1.172 | available |
| Nearest-wins across nested project `agents/` dirs | 2.1.178 | available |
| Background subagents surface permission prompts | 2.1.186 | available |
| Background is the **default**; `Explore` inherits session model | 2.1.198 | available |
| `/agents` wizard **removed** (prints a reminder instead) | 2.1.198 | **removed** — ccstack fills a real gap here |
| `CLAUDE_CODE_SUBAGENT_MODEL=inherit` == unset | 2.1.196 | available |
| Subagents inherit extended-thinking config | 2.1.198 | available |
| API-error reporting instead of error-as-findings | 2.1.199 / 2.1.200 | available |
| `permissionMode: manual` alias | 2.1.200 | available |
| `isolation: worktree` confines Bash to the worktree | 2.1.203 | available |
| `/doctor` reports duplicate agent names | 2.1.205 | available |
| Sibling roster for `SendMessage` | 2.1.206 | available |
| Empty-`tools` resolution fails the launch loudly | 2.1.208 | available |
| Subagent output scanning | 2.1.210 | available |
| Worktree check covers the whole repo | 2.1.210 | available |
| Per-invocation `model` survives resume | 2.1.211 | available |
| 200-subagent session cap, `CLAUDE_CODE_MAX_SUBAGENTS_PER_SESSION` | 2.1.212 | available |

`model` resolution order (highest first): `CLAUDE_CODE_SUBAGENT_MODEL` env → per-invocation `model`
parameter → frontmatter `model` → main conversation's model. Values excluded by an org's
`availableModels` allowlist are skipped silently and the agent runs on the inherited model.

---

## 10. Doc-vs-reality discrepancies

1. **Agent precedence is the inverse of skill precedence, in adjacent official docs.** Sub-agents:
   project (3) beats user (4). Skills: *"personal overrides project."* Both cannot describe one
   coherent model. **ccstack must implement two separate resolvers and display provenance
   ("this definition wins, from `<abs path>`") rather than asserting a rule.** Verify each
   empirically before shipping the effective-config view.

2. **`cc-surface-facts.md` §3 is incomplete and partly wrong.** It lists 4 frontmatter fields
   (`description`, `tools`, `model`, `memory`); there are **18**. It also says *"No enable/disable
   toggle beyond plugin install/file removal/managed policy"* — but `permissions.deny: ["Agent(x)"]`
   is a clean, documented, reversible per-agent toggle at any settings scope.

3. **`cc-surface-facts.md` §8 omits that agents live-reload.** They do, within seconds, no restart.

4. **`disallowedTools` semantics conflict between docs and binary.** Public docs: *"If both are set,
   `disallowedTools` is applied first, then `tools` is resolved against the remaining pool."* The
   binary's own field description: *"Tools removed from the default set. **Ignored if `tools` is
   set.**"* These are different behaviours. No corpus file sets both, so it is untested here.
   **ccstack must not compute an "effective tools" list from both fields** until this is verified
   empirically — show the declared fields and a warning instead of a confidently wrong derivation.

5. **`/agents` no longer creates agents** (≥2.1.198) — the interactive wizard was removed and the
   command now just prints a reminder to ask Claude or edit the files. **ccstack's agent editor
   fills a gap Anthropic actively vacated**, which strengthens the product case for the Agents
   screen.

6. **`claude agents --json` is misleadingly named** — it lists running *sessions*, not agent
   definitions. `cc-surface-facts.md` §11 implies it enumerates agents. Useful for the
   "needs a new session" chip; useless for the agent list.

7. **Duplicate agent names resolve by filesystem read order** — explicitly undefined in the docs —
   and there are **4 live collisions in the user's `sample-workspace` repo** (§1.2). A detector is the
   highest-value agent-screen feature, and it also implies shared `agent-memory/<name>/`
   directories.

8. **`memory` silently grants `Read`/`Write`/`Edit`**, overriding a narrower `tools` allowlist. The
   declared tool list is not the effective one.

9. **Plugin agents silently drop `hooks`, `mcpServers`, `permissionMode`** with no warning. Adoption
   into the truth repo is what activates them — a real behavioural change, not just a file copy.

10. **`effort` accepts an integer** per the binary, though public docs list only named levels.

11. **`initialPrompt` is inert for subagents** — it only fires when the agent is the main session.
    The public field table doesn't say this; the binary's description does.

12. **An official Anthropic plugin's agent text still references the `Task` tool** (renamed to
    `Agent` in 2.1.63, §5.2) — evidence that plugin content lags the platform, and that ccstack
    should treat plugin-cache content as untrusted-by-staleness as well as read-only.

13. **The agent corpus has zero undocumented keys** — the opposite of skills, where ~⅓ of
    in-the-wild keys are inert. Agents can have a strict, opinionated editor; skills cannot.

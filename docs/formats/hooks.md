# Hooks — Format Reference

> **Validated against Claude Code `2.1.215`** on 2026-07-20. Event inventory and handler shapes
> derived from the JSON Schema at <https://json.schemastore.org/claude-code-settings.json>
> (`hooks` property + `$defs.hookMatcher` + `$defs.hookCommand`), cross-checked against
> <https://code.claude.com/docs/en/hooks> and against real hook definitions on this machine.
>
> **Additionally verified against the shipped binary** at
> `/Users/example/.local/share/claude/versions/2.1.215` (247 MB). Binary evidence closes three
> questions the docs leave open or answer incorrectly: the event inventory is exactly 30 (§4.0),
> the cross-scope merge is a **union with a composite per-type dedup key** (§3.8), and matcher
> objects with `when` **do not exist** (§5.1, §11.8). Sections resting on decompiled logic are
> labeled — identifiers are minified, so control flow is exact but naming is inferred.
>
> This file **replaces §4 and the hooks rows of §8/§11** of `docs/cc-surface-facts.md`.
> **The most important correction: hooks in settings files LIVE-RELOAD in 2.1.215. They do not
> require a new session.** See [§8](#8-when-hook-changes-take-effect) and
> [§11](#11-doc-vs-reality-discrepancies).

---

## 1. Where hooks are defined

| Location | Scope | Shareable | Loaded |
|---|---|---|---|
| `~/.claude/settings.json` | all projects | no | startup + **live reload** |
| `<cwd>/.claude/settings.json` | one project | yes, committed | startup + **live reload** |
| `<repo-root>/.claude/settings.local.json` | one project | no, gitignored | startup + **live reload** |
| Managed policy settings (see `settings.md` §1.2) | organization | admin-controlled | startup + **live reload** |
| `<plugin>/hooks/hooks.json` | while the plugin is enabled | yes, bundled | **when the plugin is loaded/updated** |
| Skill / agent YAML frontmatter | that component's lifetime | yes, in the component file | while the component is active |

Hooks from all sources **load together** and merge as a **union** (mechanism proven in §3.8);
`allowManagedHooksOnly` is the only switch that suppresses non-managed sources (see §9).

### 1.1 Provenance vocabulary — use Claude Code's own labels

The binary carries a fixed setting-source enum and three parallel label tables. **ccstack should
reuse this vocabulary verbatim** so its provenance column matches `/hooks`, `/permissions`, and
`/doctor` rather than inventing synonyms:

| Internal id | Short label | Long label |
|---|---|---|
| `userSettings` | User | user settings |
| `projectSettings` | Project | shared project settings |
| `localSettings` | Local *(“project, gitignored”)* | project local settings |
| `flagSettings` | Flag | command line arguments |
| `policySettings` | Managed | enterprise managed settings |

The load order is the literal array
`["userSettings","projectSettings","localSettings","flagSettings","policySettings"]` — matching
the precedence chain in `settings.md` §1.1 (later wins for scalars; hooks union regardless).

Hook rows additionally carry a `hookSource` derived at match time, which is **not** one of the
above: `settings`, `plugin` / `plugin:<name>`, or `skill` / `skill:<name>`. Three further label
values exist for non-settings origins: **Plugin**, **Built-in**, **MCP**. The `hookSource` tag
is what distinguishes a plugin-provided hook from a user-authored one in the effective view, and
it is also the dedup-key prefix (§3.8).

Hooks are **NOT** configurable from `.mcp.json`, `plugin.json`, or `marketplace.json`.

**Project hooks have no parent-directory fallback.** `hooks` loads from the *current working
directory's* `.claude/settings.json` only — unlike commands and output styles, which search cwd
and its parents.

---

## 2. Configuration shape

### 2.1 In settings files

```jsonc
{
  "hooks": {
    "<EventName>": [            // array of hookMatcher
      {
        "matcher": "Edit|Write",   // optional; see §5
        "hooks": [                 // required; array of hookCommand
          { "type": "command", "command": "prettier --write", "timeout": 5 }
        ]
      }
    ]
  }
}
```

- The `hooks` object is `additionalProperties: false` — **an unknown event name is a schema
  error.** ccstack must validate event names against the §4 inventory.
- `hookMatcher` is `additionalProperties: false`, requires `hooks`, and allows only
  `matcher` + `hooks`.
- Each entry in `hooks[]` is a `hookCommand`, one of **five** discriminated shapes (§3), each
  `additionalProperties: false`.

### 2.2 In a plugin: `<plugin>/hooks/hooks.json`

The plugin file **wraps the same object one level deeper** and may carry a `description`:

```jsonc
{
  "description": "Optional human-readable description of this hook bundle",
  "hooks": {
    "SessionStart": [ { "matcher": "startup|clear|compact",
                        "hooks": [ { "type": "command",
                                     "command": "\"${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd\" session-start",
                                     "async": false } ] } ]
  }
}
```

**Exact differences from settings:**

| | settings file | plugin `hooks/hooks.json` |
|---|---|---|
| Root | `hooks` is one key among ~125 others | the file's **entire** content; `hooks` is the top key |
| Extra keys | n/a | `description` (string) is accepted at root |
| Path references | `$CLAUDE_PROJECT_DIR`, absolute paths | **`${CLAUDE_PLUGIN_ROOT}`** — required, since the install path changes on every update |
| Lifetime | live-reloaded with the settings file | reloaded when the plugin is loaded/updated |
| Disable | edit the file | disable the plugin in `enabledPlugins` |

`${CLAUDE_PLUGIN_ROOT}` **must** be used for any script the plugin ships — the plugin cache path
embeds the version (`~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`), so a hardcoded
path breaks on the next update. Companion placeholders: `${CLAUDE_PLUGIN_DATA}` (persistent
across updates) and `${user_config.*}` (plugin user config, **exec form only**).

### 2.3 In skill / agent frontmatter

```yaml
---
name: secure-operations
description: Security-checked operations
hooks:
  PreToolUse:
    - matcher: "Bash"
      hooks:
        - type: command
          command: "./scripts/security-check.sh"
---
```

Same JSON structure expressed as YAML. Scoped to the component's lifetime and cleaned up on
exit. **For subagents, `Stop` hooks are automatically converted to `SubagentStop`.** The `once`
field (run once per session, then remove itself) is available **only** in skill/agent
frontmatter.

---

## 3. Handler types (`$defs.hookCommand`)

Five variants. `type` is the discriminator; every variant is `additionalProperties: false`.

### 3.1 Fields common to all types

| Field | Type | Notes |
|---|---|---|
| `type` | required const | `command` \| `prompt` \| `agent` \| `http` \| `mcp_tool` |
| `timeout` | number > 0 | Seconds. Defaults differ per type (below) and are **lowered per event**: 30s on `UserPromptSubmit`, 10s on `MessageDisplay`. |
| `if` | string | Permission-rule-syntax filter, e.g. `"Bash(git *)"`. **Evaluated only on `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `PermissionDenied`. On any other event, a handler with `if` set NEVER runs.** |
| `statusMessage` | string | Custom spinner text while the hook runs. |

### 3.2 `command` (the overwhelmingly dominant type in practice)

| Field | Type | Notes |
|---|---|---|
| `command` | string, required, minLength 1 | Shell command or executable. |
| `args` | string[] | **Exec form.** When present, spawns directly with no shell — no tokenization, no glob/pipe/redirect expansion, and **path placeholders never need quoting**. |
| `async` | boolean | Run in background without blocking. |
| `asyncRewake` | boolean | Background, and **wakes the model when the hook exits 2**. Implies `async`. |
| `shell` | `bash` \| `powershell` | `bash` uses the login shell (bash/zsh/sh); `powershell` uses pwsh. Default `bash`. |
| `timeout` | number | Default **600s**. |

Undocumented-in-schema but observed in a shipped plugin and clearly supported: **`rewakeMessage`**
and **`rewakeSummary`** (strings) accompany `asyncRewake` — see the real example in §7.2. They
are **not** in the schema's `hookCommand` variant, which is `additionalProperties: false`.
**This is a live schema-vs-reality conflict — see §11.3.**

**Exec vs shell form:**

- *Shell form* (no `args`): `command` goes to the shell, which tokenizes and expands. Wrap path
  placeholders in double quotes to survive spaces.
- *Exec form* (`args` present): `command` is resolved on `PATH` and spawned with `args` as the
  argument vector, each element passed exactly as written. **Preferred whenever a placeholder is
  involved.**

### 3.3 `http`

| Field | Type | Notes |
|---|---|---|
| `url` | string, required | Receives the hook input JSON as a POST body, `Content-Type: application/json`. |
| `headers` | object of string | Values support `$VAR` / `${VAR}` interpolation. |
| `allowedEnvVars` | string[] | Names permitted for interpolation. **If unset, NO env-var interpolation happens at all.** Effective set = intersection with the global `httpHookAllowedEnvVars`. |
| `timeout` | number | Default 600s. |

Response contract: 2xx + empty body → success · 2xx + plain text → success, text becomes context
· 2xx + JSON → parsed as a decision · non-2xx → **non-blocking** error, execution continues ·
connection failure/timeout → non-blocking error.

> **An HTTP hook cannot block via status code.** It must return **2xx with JSON** containing
> `decision: "block"` or `permissionDecision: "deny"`.

### 3.4 `mcp_tool`

| Field | Type | Notes |
|---|---|---|
| `server` | string, required | A configured, **already-connected** MCP server. Plugin-bundled form: `plugin:<name>:<server>`. |
| `tool` | string, required | Tool name on that server. |
| `input` | object | Arguments. String values support `${path}` substitution from the hook input JSON, e.g. `${tool_input.file_path}`, `${cwd}`, `${tool_name}`. |
| `timeout` | number | Default 600s. |

Non-blocking error if the server isn't connected or the tool errors.

### 3.5 `prompt` (LLM single-turn)

| Field | Type | Notes |
|---|---|---|
| `prompt` | string, required | Use `$ARGUMENTS` for the hook input JSON. Escape a literal `$` as `\$`. |
| `model` | string | Defaults to a fast model. |
| `timeout` | number | Default **30s**. |
| `continueOnBlock` | boolean, default false | On `ok: false`, feed the reason back and continue the turn instead of stopping (implemented as `continue: true` on the resulting `decision: "block"`). |

### 3.6 `agent` (multi-turn, experimental)

| Field | Type | Notes |
|---|---|---|
| `prompt` | string, required | `$ARGUMENTS` placeholder. |
| `model` | string | Defaults to a fast model. |
| `timeout` | number | Default **60s**. |

Spawns a subagent with Read/Grep/Glob access. **Experimental; may change.**

### 3.7 Type availability per event

Not every event accepts every type. Documented restrictions:

- `SessionStart`, `Setup`: `command` and `mcp_tool` only (**no `prompt`/`agent`**).
- `ConfigChange`, `WorktreeCreate`, `WorktreeRemove`: **command handlers only**.
- `/hooks` menu displays all five types with their source labels.

### 3.8 Merge and deduplication — **decompiled from the 2.1.215 binary · Confidence: High**

The docs say only that command hooks dedupe on `command`+`args`, HTTP on `url`, and "others are
not deduplicated". **That is incomplete and wrong in two places.** The shipped matching function
(recovered from the binary; identifiers are minified but the logic is unambiguous) does this:

**Step 1 — collect.** All `hookMatcher` groups for the event, from **every source**, are
concatenated and `flatMap`ped into individual handlers. This **settles the open question in
`settings.md` §2.5: hooks are a UNION across scopes and plugins, not an override.** Each handler
is tagged with `pluginRoot`, `pluginId`, `skillRoot`, and a derived `hookSource`.

**Step 2 — filter by matcher.** Groups whose `matcher` doesn't match the query string are
dropped (see §5).

**Step 3 — dedupe, per type, with a composite key.** Every type **except** `callback` and
`function` (both SDK-internal, never file-configurable) is deduped via `Map`:

| Type | Dedup key (`\0` = NUL separator) |
|---|---|
| `command` | `<pluginRoot∥skillRoot∥"">` `\0` `<shell ?? default>` `\0` `<command>` `\0` `<JSON(args ?? null)>` `\0` `<if ?? "">` |
| `prompt` | `<scope>` `\0` `<prompt>` `\0` `<if ?? "">` |
| `agent` | `<scope>` `\0` `<prompt>` `\0` `<if ?? "">` |
| `http` | `<scope>` `\0` `<url>` `\0` `<if ?? "">` |
| `mcp_tool` | `<scope>` `\0` `<server>` `\0` `<tool>` `\0` `<JSON(input ?? {})>` `\0` `<if ?? "">` |

Four corrections to the documented rule, each of which changes ccstack's effective-hooks count:

1. **`prompt`, `agent`, and `mcp_tool` ARE deduped.** The docs say they aren't.
2. **Every key is prefixed by the plugin/skill root** (`pluginRoot ?? skillRoot ?? ""`). Two
   plugins shipping a byte-identical command **both run** — dedup is scoped, not global. Only
   handlers from the *same* plugin (or both from plain settings) collapse.
3. **`if` is part of every key.** The `security-guidance` pattern in §7.2 — five handlers with
   an identical `command`, differing only by `if` — survives dedup precisely because of this.
   Keying on `command`+`args` alone, as documented, would wrongly collapse them to one.
4. **`shell` is part of the command key**, so the same command under `bash` and `powershell` is
   two distinct handlers.

**Step 4 — evaluate `if`.** Handlers carrying `if` on a non-tool event are **dropped with a
debug log** (`Hook if condition "…" cannot be evaluated for non-tool event …`) — confirming the
"never runs" rule in §3.1 is a silent skip, not an error.

**Step 5 — event-specific exclusion.** On `SessionStart` and `Setup`, **`http` handlers are
filtered out** with a log (`HTTP hooks are not supported for …`). This restriction is *stronger*
than §3.7's documented "command and mcp_tool only" — verified in code, and it fails silently.

**Observability:** the function emits, at verbose level,
`Matched <N> unique hooks for query "<q>" (<M> before deduplication)`. **Running
`claude --debug hooks` prints ccstack's expected dedup arithmetic directly** — the cheapest
possible acceptance test for the effective-hooks engine.

**Ordering** of the final list is by type: command → prompt → agent → http → mcp_tool →
callback → function. Not source order, and not settings-precedence order.

---

## 4. Complete event inventory (30 events)

The schema's `hooks` object has exactly **30** properties. Columns: **Blocks** = can exit-2 or a
JSON decision stop the action · **Matcher** = what the `matcher` string filters on.

### 4.0 Empirically verified against the shipped binary — **Confidence: High**

The inventory below is not merely schema-derived. The 2.1.215 binary
(`/Users/example/.local/share/claude/versions/2.1.215`, 247 MB) contains a **literal
30-element event-name array** whose members are exactly the schema's 30 properties — **no extra
event, no missing event**:

```
PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Notification, UserPromptSubmit,
UserPromptExpansion, SessionStart, SessionEnd, Stop, StopFailure, SubagentStart, SubagentStop,
PreCompact, PostCompact, PermissionRequest, PermissionDenied, Setup, TeammateIdle, TaskCreated,
TaskCompleted, Elicitation, ElicitationResult, ConfigChange, WorktreeCreate, WorktreeRemove,
InstructionsLoaded, CwdChanged, FileChanged, MessageDisplay
```

Reproduce with:

```bash
python3 - <<'PY'
import re
txt=open('/Users/example/.local/share/claude/versions/2.1.215','rb').read().decode('latin-1')
for m in re.finditer(r'(?:"[A-Za-z][A-Za-z0-9_]{2,30}"\s*,\s*){5,}"[A-Za-z][A-Za-z0-9_]{2,30}"', txt):
    toks=re.findall(r'"([A-Za-z][A-Za-z0-9_]{2,30})"', m.group(0))
    if 'PostToolUseFailure' in toks and len(toks)>=18: print(len(toks), toks)
PY
```

**This closes the "docs may omit an event" risk: the docs, the schema, and the binary agree on
all 30.** ccstack can safely treat this list as closed and reject unknown event names (which the
schema's `additionalProperties: false` already requires).

A **second, 18-element set** sits adjacent in the binary and is a different thing worth naming:

```
PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, PermissionDenied,
UserPromptExpansion, SessionStart, SessionEnd, Setup, PreCompact, PostCompact, Notification,
SubagentStart, SubagentStop, Elicitation, ElicitationResult, ConfigChange, InstructionsLoaded
```

— i.e. **the events that accept a `matcher`**, immediately followed by a 5-element set
`{PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, PermissionDenied}`, which is
**exactly the documented `if`-eligible event list**. Independent binary-level confirmation of
both the matcher-support and `if`-scope rules in §5. **Confidence: High** (identifier names are
minified, so the *interpretation* of each set is inferred from its membership — but the
membership itself is exact).

### 4.1 Session lifecycle

| Event | Fires | Matcher | Blocks | Input | Output |
|---|---|---|---|---|---|
| `SessionStart` | Session begins or resumes | `startup`, `resume`, `clear`, `compact` | No | `source`, `model?`, `agent_type?`, `session_title?` | `additionalContext`, `initialUserMessage` (headless `-p` only), `sessionTitle` (startup/resume only), **`watchPaths[]`** (absolute paths that then drive `FileChanged`), **`reloadSkills`** (bool — re-scan skill dirs) |
| `Setup` | `--init`, `--init-only`, `--maintenance` in `-p` mode. **UNDOCUMENTED per schema.** | `init`, `maintenance` | No | `setup_type` | plain stdout becomes context |
| `SessionEnd` | Session terminates | `clear`, `resume`, `logout`, `prompt_input_exit`, `bypass_permissions_disabled`, `other` | No | `session_end_reason` | stderr shown to user only |

### 4.2 Turn lifecycle

| Event | Fires | Matcher | Blocks | Input | Output |
|---|---|---|---|---|---|
| `UserPromptSubmit` | Before Claude processes the prompt | **none** | **Yes** — blocks *and erases* the prompt | `prompt` | `decision:"block"` + `reason`; `additionalContext`. Timeout default **30s**. |
| `UserPromptExpansion` | A typed command expands into a prompt, before it reaches Claude | command/skill name | **Yes** | `command_name`, `command_text` | `decision:"block"` + `reason` |
| `Stop` | Claude finishes responding. **Does not run on user interrupt.** | **none** | **Yes** — prevents stop, continues the conversation | `last_assistant_message` | `decision:"block"` + `reason`; `additionalContext` (non-error feedback) |
| `StopFailure` | Turn ends due to an API error | `rate_limit`, `overloaded`, `authentication_failed`, `oauth_org_not_allowed`, `billing_error`, `invalid_request`, `model_not_found`, `server_error`, `max_output_tokens`, `unknown` | No | `error_type`, `error_message` | **output and exit code ignored** |
| `MessageDisplay` | While assistant text is displayed | **none** | No | `message_text` | `displayContent` — **replaces the on-screen text only**; transcript and what Claude sees are unchanged. Timeout default **10s**. |
| `Notification` | Claude Code emits a notification | `permission_prompt`, `idle_prompt`, `auth_success`, `elicitation_dialog`, `elicitation_complete`, `elicitation_response`, `agent_needs_input`, `agent_completed` | No | `notification_type`, `message`, `title?` | stderr shown to user only |

### 4.3 Tool / agentic loop

| Event | Fires | Matcher | Blocks | Input | Output |
|---|---|---|---|---|---|
| `PreToolUse` | Before a tool executes | tool name | **Yes** | `tool_name`, `tool_input` | `permissionDecision`: `allow`\|`deny`\|`ask`\|`defer`; `permissionDecisionReason`; **`updatedInput`** (replaces tool args); `additionalContext` |
| `PermissionRequest` | A permission dialog appears | tool name | **Yes** | `tool_name`, `tool_input`, `permission_rules[]` | `decision.behavior`: `allow`\|`deny`; `decision.updatedInput`; **`decision.recordRule`** (persist as a rule so the user isn't asked again) |
| `PermissionDenied` | The **auto-mode classifier** denied a call | tool name | No | `tool_name`, `tool_input` | `retry` (bool — tells the model it may retry) |
| `PostToolUse` | After a tool succeeds | tool name | **Yes** | `tool_name`, `tool_input`, `tool_result` | `decision:"block"` + `reason`; **`updatedToolOutput`** (replaces the result); `additionalContext` |
| `PostToolUseFailure` | After a tool fails | tool name | **Yes** | `tool_name`, `tool_input`, `tool_error` | `decision:"block"` + `reason` |
| `PostToolBatch` | After a full **parallel batch** resolves, before the next model call | **none** | **Yes** — stops the agentic loop | `tool_calls[]` of `{tool_name, tool_input, tool_result}` | `decision:"block"` + `reason` |
| `SubagentStart` | A subagent is spawned | agent type — `general-purpose`, `Explore`, `Plan`, custom names, plugin-scoped `^my-plugin:reviewer$` | No | `agent_type` | `additionalContext` |
| `SubagentStop` | A subagent finishes responding | agent type (same set) | **Yes** | `agent_type`, `last_assistant_message` | same as `Stop` |

### 4.4 Tasks & teams

| Event | Fires | Matcher | Blocks | Input | Output |
|---|---|---|---|---|---|
| `TaskCreated` | A task is created via `TaskCreate` | **none** | **Yes** — rolls back creation | `task_title`, `task_description` | `decision:"block"` + `reason` |
| `TaskCompleted` | A task is being marked complete | **none** | **Yes** — prevents completion | `task_id`, `task_title` | `decision:"block"` + `reason` |
| `TeammateIdle` | An agent-team teammate is about to go idle. **Experimental.** | **none** | **Yes** — keeps the teammate working | `agent_name` | `decision:"block"` + `reason` |

### 4.5 Context, config, compaction

| Event | Fires | Matcher | Blocks | Input | Output |
|---|---|---|---|---|---|
| `InstructionsLoaded` | A `CLAUDE.md` or `.claude/rules/*.md` is loaded into context — at session start **and** on lazy loads | `session_start`, `nested_traversal`, `path_glob_match`, `include`, `compact` | No — audit/observability only | `file_path`, `load_reason` | exit code ignored |
| `ConfigChange` | Settings, managed settings, or skill files change **during a session** | `user_settings`, `project_settings`, `local_settings`, `policy_settings`, `skills` | **Yes** — blocks the change, **except `policy_settings`** (audit-only) | `config_source`, `changed_fields[]` | `decision:"block"` + `reason`. **Command handlers only.** |
| `PreCompact` | Before context compaction | `manual`, `auto` | **Yes** | `compaction_type` | `decision:"block"` + `reason` |
| `PostCompact` | After compaction completes | `manual`, `auto` | No | `compaction_type`, `tokens_saved` | stderr only |

> **`ConfigChange` is direct proof that settings — including hooks — are watched and applied
> mid-session.** It also gives ccstack a hook it could itself register to detect external edits.

### 4.6 Filesystem & worktrees

| Event | Fires | Matcher | Blocks | Input | Output |
|---|---|---|---|---|---|
| `CwdChanged` | Working directory changes | **none** (matchers ignored) | No | `cwd`, `previous_cwd` | stderr only |
| `FileChanged` | A **watched** file is created, modified, or deleted | **literal filenames only**, e.g. `.envrc\|.env` — narrower exact-match set (letters, digits, `_`, `\|`; **no hyphens or commas**), no regex | No | `file_path`, `file_event_type` (`created`\|`modified`\|`deleted`) | stderr only |
| `WorktreeCreate` | A worktree is created via `--worktree` or subagent `isolation:"worktree"` | **none** | **Yes** — *any* non-zero exit fails creation | `worktree_path` (requested) | **must return the absolute created path** — either `worktreePath` in JSON or bare stdout. Replaces default git worktree behavior. **Command handlers only.** |
| `WorktreeRemove` | A worktree is removed at session exit / subagent finish | **none** | No — cannot block removal | `worktree_path` | stderr only. **Command handlers only.** |

`FileChanged` only fires for paths registered via a `SessionStart` hook's `watchPaths` output
(or equivalent mechanisms).

### 4.7 MCP elicitation

| Event | Fires | Matcher | Blocks | Input | Output |
|---|---|---|---|---|---|
| `Elicitation` | An MCP server requests user input during a tool call | MCP server name | **Yes** | `mcp_server`, `tool_name`, `form_fields[]` of `{name, type, label, required}` | `action`: `accept`\|`decline`\|`cancel`; `content` = field values |
| `ElicitationResult` | After the user responds, **before** the response goes back to the server | MCP server name | **Yes** — blocking becomes a decline | `mcp_server`, `tool_name`, `user_response{}` | `action`; `content` (override field values) |

---

## 5. Matcher syntax

### 5.1 Evaluation rules

| `matcher` value | Interpreted as |
|---|---|
| `"*"`, `""`, or **omitted** | match everything |
| contains only letters, digits, `_`, `-`, spaces, `,`, `\|` | **exact string or list**: `Bash`, `Edit\|Write`, `Edit, Write` |
| contains **any other character** | **JavaScript regex, unanchored** (`RegExp.prototype.test`) |

**Exact source of that classification (decompiled, 2.1.215) — Confidence: High.** The matcher
function branches on one of two regexes, selected by whether the event is in the
matcher-supporting set:

```js
// wide form  (matcher-supporting events): /^[a-zA-Z0-9_|, -]+$/   → split on /[|,]/, trim
// narrow form (all other events)        : /^[a-zA-Z0-9_|]+$/      → split on "|"   only
// neither matches → new RegExp(matcher), unanchored .test()
// invalid regex  → logged "Invalid regex pattern in hook matcher: …" and treated as NO MATCH
```

Two things the prose docs don't tell you:

- **The regex fallback tests more than the plain tool name.** On a miss it retries against tool
  *aliases* and expanded tool-name forms. So a matcher can match a tool under a name the user
  never typed — relevant when ccstack previews "which tools does this match".
- **An invalid regex fails closed** (no match) with only a debug log, not a startup error. A
  typo'd matcher silently disables the hook. **Worth a ccstack lint: compile every regex matcher
  at validation time.**

The "narrow form" is the `FileChanged`-style set noted below — it is applied to every event
*outside* the 18-member matcher-supporting list, which is the mechanism behind that restriction.

**`matcher` is a STRING, never an object. There is no `when` key.** The schema's
`$defs.hookMatcher` is `additionalProperties: false` and permits exactly two keys — `matcher`
(string) and `hooks` (array) — so a matcher object carrying `when` is a **hard schema error**,
not an advanced form. Verified at the binary level too: `"when"` occurs 40 times in the 2.1.215
binary and **zero** of those occurrences are in a hook or matcher context. All 6 real
`hooks.json` files and all 5 real settings-based hook configs on this machine use the plain
string form. **Confidence: High.**

`cc-surface-facts.md` §4 claims "matcher objects with `when`" exist. **They do not** — see
§11.8. Conditional per-handler logic is spelled `if` (a *handler* field, not a matcher field);
see §5.4.

**The unanchored regex is the classic footgun:** `Edit.*` matches `Edit` *and* `NotebookEdit`.
Use `^Edit$` for a whole-string match. ccstack should warn when a matcher will be regex-evaluated
and preview which known tools/agents it matches.

Version gates:
- **Hyphens** in the exact-match set: **v2.1.195+**. On earlier versions a hyphen forces regex
  evaluation — anchor as `^code-reviewer$`.
- **Comma separators with whitespace**: **v2.1.191+**.
- Both satisfied at 2.1.215.

`FileChanged` uses a **narrower** exact-match set (letters, digits, `_`, `|` — no hyphens, no
commas) and is **literal only, never regex**.

### 5.2 Matcher domain per event

Summarized in §4 per event. Events with **no matcher support** (always fire, matcher ignored):
`UserPromptSubmit`, `Stop`, `PostToolBatch`, `CwdChanged`, `TeammateIdle`, `TaskCreated`,
`TaskCompleted`, `WorktreeCreate`, `WorktreeRemove`, `MessageDisplay`, `InstructionsLoaded`
(the docs list load-reason matchers for `InstructionsLoaded` in one place and "does not support
matchers" in the schema description — see §11.4).

### 5.3 MCP tool naming in matchers

MCP tools are `mcp__<server>__<tool>`.

- **To match all tools from a server you must append `.*`**: `mcp__memory__.*`. A bare
  `mcp__memory` does **not** match in a hook matcher (this differs from *permission* rules,
  where bare `mcp__puppeteer` does match all tools — a genuine asymmetry ccstack must not
  paper over).
- `mcp__.*__write.*` — any `write*` tool from any server.
- Plugin-bundled servers: `mcp__plugin_<plugin-name>_<server-name>__<tool>`, e.g.
  `mcp__plugin_my-plugin_db__query`; matcher `mcp__plugin_my-plugin_db__.*`. Use the same scoped
  name in `if`.

### 5.4 `if` vs `matcher`

They are different filters and stack:

- `matcher` sits on the **hookMatcher** (the group) and filters the event context.
- `if` sits on the **individual handler** and applies permission-rule syntax to the tool call —
  **only on the five tool-related events**. Elsewhere, a handler with `if` **never runs at all**,
  which is a silent-no-op ccstack should flag as a validation warning.

`if` Bash-matching subtleties (documented):

| Pattern | Command | Runs? | Why |
|---|---|---|---|
| `Bash(git *)` | `FOO=bar git push` | yes | leading assignments stripped |
| `Bash(git *)` | `npm test && git push` | yes | subcommands checked |
| `Bash(rm *)` | `echo $(rm -rf /)` | yes | `$()` / backtick subcommands checked |
| `Bash(rm *)` | `echo $(date)` | no | no subcommand matches |
| `Bash(git push *)` | `echo $(date)` | **yes** | patterns longer than a command name run anyway |

---

## 6. Execution contract

### 6.1 Exit codes

| Exit | Meaning | stdout | Effect |
|---|---|---|---|
| `0` | success | parsed as JSON output | per-event behavior |
| `2` | **blocking error** | ignored — **stderr** is used | blocks, per §4 |
| any other (incl. `1`) | non-blocking error | ignored — stderr used | error notice shown, execution continues |

**Exit 1 does not block.** Only 2 does. (`WorktreeCreate` is the exception: *any* non-zero exit
fails creation.)

### 6.2 Universal JSON output fields (all events)

```jsonc
{
  "continue": true,            // false stops processing entirely
  "stopReason": "…",           // shown to the user when continue:false; NOT shown to Claude
  "suppressOutput": false,     // hide hook stdout from the transcript
  "systemMessage": "…",        // warning shown to the user
  "terminalSequence": "…"      // terminal escape sequence, see below
}
```

Context injection:

```jsonc
{ "hookSpecificOutput": { "hookEventName": "PreToolUse",   // required
                          "additionalContext": "…" } }
```

Where injected context lands: `SessionStart`/`Setup`/`SubagentStart` → before the first prompt ·
`UserPromptSubmit`/`UserPromptExpansion` → with the prompt · `PreToolUse`/`PostToolUse`/
`PostToolUseFailure`/`PostToolBatch` → next to the tool result · `Stop`/`SubagentStop` → at turn
end, conversation continues.

**Limit: 10,000 characters per output string.** Beyond that the text is saved to a file and only
a preview + path is shown. Injected text is written into the transcript, so on resume it replays
from the transcript with stale timestamps.

`terminalSequence` accepts OSC 0/1/2 (titles), OSC 9 (iTerm2/ConEmu/Windows Terminal/WezTerm,
incl. `9;4` taskbar progress), OSC 99 (Kitty), OSC 777 (urxvt/Ghostty/Warp), and bare BEL.
**Rejected:** CSI sequences, OSC palette, OSC 8 hyperlinks, OSC 52 clipboard, OSC 1337.

### 6.3 Decision-control patterns

| Pattern | Events |
|---|---|
| top-level `decision:"block"` + `reason` | `UserPromptSubmit`, `UserPromptExpansion`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStop`, `ConfigChange`, `PreCompact`, `TaskCreated`, `TaskCompleted`, `TeammateIdle` |
| `hookSpecificOutput.permissionDecision` | `PreToolUse` |
| `hookSpecificOutput.decision.behavior` | `PermissionRequest` |
| `hookSpecificOutput.retry` | `PermissionDenied` |
| `hookSpecificOutput.action` | `Elicitation`, `ElicitationResult` |
| `hookSpecificOutput.updatedToolOutput` | `PostToolUse` |
| `hookSpecificOutput.displayContent` | `MessageDisplay` |
| `hookSpecificOutput.worktreePath` (or bare stdout) | `WorktreeCreate` |
| exit 0 + plain stdout becomes context | `SessionStart`, `Setup` |
| no decision control at all | `WorktreeRemove`, `Notification`, `SessionEnd`, `PostCompact`, `InstructionsLoaded`, `StopFailure`, `CwdChanged`, `FileChanged` |

### 6.4 Hooks vs permission rules

- PreToolUse hooks **do not bypass** deny/ask rules. A matching deny still blocks and a matching
  ask still prompts even when the hook returned `allow`.
- A hook exiting **2 takes precedence over allow rules** — it stops the call before permission
  rules are evaluated. This is the documented way to build "allow all Bash except these":
  put `"Bash"` in `allow` and reject specific commands from a PreToolUse hook.

### 6.5 Hook process environment

Set by Claude Code: `CLAUDE_PROJECT_DIR`, `CLAUDE_PLUGIN_ROOT`, `CLAUDE_PLUGIN_DATA`,
`CLAUDE_PLUGIN_OPTION_<KEY>`, `CLAUDE_EFFORT` (`low`…`max`), `CLAUDE_CODE_REMOTE` (`"true"` in
web environments, v2.1.199+), `CLAUDE_CODE_BRIDGE_SESSION_ID` (Remote Control, v2.1.199+).

**Stripped by Claude Code:** all `OTEL_*` exporter variables are removed from every subprocess.

`env` from settings is applied to hook subprocesses (see `settings.md` §2.6).

### 6.6 Common input fields (every event)

```jsonc
{
  "session_id": "…",
  "prompt_id": "…",            // UUID matching the OTel event; absent until first input (2.1.196+)
  "transcript_path": "…",
  "cwd": "…",
  "permission_mode": "default|plan|acceptEdits|auto|dontAsk|bypassPermissions",
  "hook_event_name": "…",
  "effort": { "level": "low|medium|high|xhigh|max" },
  "agent_id": "…",             // subagent context only
  "agent_type": "…"            // subagent context only
}
```

---

## 7. Real examples from this machine

### 7.1 User settings — a `SubagentStart` hook (agent-type matcher)

`/Users/example/.claude/settings.json`:

```json
{
  "hooks": {
    "SubagentStart": [
      {
        "matcher": "tldraw-offline",
        "hooks": [
          { "type": "command",
            "command": "sh '/Users/example/skills/tldraw-offline/inject-server-context.sh' SubagentStart" }
        ]
      }
    ]
  }
}
```

Matcher `tldraw-offline` contains a hyphen — exact-match on 2.1.195+, but it would have been
**regex-evaluated** on older versions. A good candidate for a ccstack lint that reports the
minimum version a given config requires.

### 7.2 Plugin hooks — `security-guidance` (the richest real example)

`/Users/example/.claude/plugins/marketplaces/claude-plugins-official/plugins/security-guidance/hooks/hooks.json`
demonstrates `description`, `${CLAUDE_PLUGIN_ROOT}`, per-handler `if`, and async rewake:

```jsonc
{
  "description": "Security guidance plugin — pattern-based warnings on edits, git-diff-based LLM review on stop",
  "hooks": {
    "SessionStart": [ { "hooks": [ { "type": "command",
        "command": "bash \"${CLAUDE_PLUGIN_ROOT}/hooks/sg-python.sh\" \"${CLAUDE_PLUGIN_ROOT}/hooks/ensure_agent_sdk.py\"",
        "timeout": 180 } ] } ],
    "PostToolUse": [
      { "matcher": "Edit|Write|MultiEdit|NotebookEdit",
        "hooks": [ { "type": "command", "command": "bash \"${CLAUDE_PLUGIN_ROOT}/hooks/sg-python.sh\" …" } ] },
      { "matcher": "Bash",
        "hooks": [
          { "type": "command",
            "command": "bash \"${CLAUDE_PLUGIN_ROOT}/hooks/sg-python.sh\" …",
            "if": "Bash(git commit:*)",
            "asyncRewake": true,
            "rewakeMessage": "Background security review of commit — address or acknowledge the findings below…",
            "rewakeSummary": "Commit security review found issues" }
          /* … four more, one per `if`: Bash(git push:*), Bash(gt create:*), Bash(gt modify:*), Bash(gt submit:*) */
        ] }
    ]
  }
}
```

Note the pattern: **one `matcher: "Bash"` group containing five handlers differentiated purely
by `if`.** This is the idiomatic way to fan out on subcommands, and ccstack's hook editor should
model `if` as a first-class per-handler field, not an afterthought.

Also note `timeout: 180` on `SessionStart` — a hook that installs dependencies. A ccstack
"slow session start" diagnostic could usefully surface long `SessionStart` timeouts.

### 7.3 Plugin hooks — `superpowers` (matcher on session-start source)

`/Users/example/.claude/plugins/cache/claude-plugins-official/superpowers/6.1.1/hooks/hooks.json`:

```json
{
  "hooks": {
    "SessionStart": [
      { "matcher": "startup|clear|compact",
        "hooks": [ { "type": "command",
                     "command": "\"${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd\" session-start",
                     "async": false } ] }
    ]
  }
}
```

The path includes the version `6.1.1` — concrete proof that `${CLAUDE_PLUGIN_ROOT}` is mandatory.
Note `matcher` deliberately omits `resume`.

### 7.4 Plugin hooks — `hookify` (no matcher = fire on everything)

`…/plugins/hookify/hooks/hooks.json` registers `PreToolUse`, `PostToolUse`, `Stop`, and
`UserPromptSubmit` each with **no matcher** and `timeout: 10`, delegating all filtering to
`python3 "${CLAUDE_PLUGIN_ROOT}/hooks/<event>.py"`.

### 7.5 Project settings hooks (4 of 11 project files)

| File | Hooks |
|---|---|
| `/Users/example/code/projects/sample-untracked/.claude/settings.json` | `PreToolUse` + `PostToolUse`, both `matcher:"Edit\|Write"`, `node "$CLAUDE_PROJECT_DIR/.claude/hooks/*.mjs"` |
| `/Users/example/code/projects/sample-monorepo/.claude/settings.json` | `PostToolUse` `Edit\|Write`, `$CLAUDE_PROJECT_DIR/.claude/hooks/bfs-nudge.sh`, `timeout: 10` |
| `/Users/example/code/projects/sample-notes/.claude/settings.json` | `SessionStart` (`async:false`, `timeout:30`), `Stop` (`async:false`, `timeout:60`), `SessionEnd` (**`async:true`**, `timeout:10`) + a `statusLine` with `refreshInterval: 1000` |
| `/Users/example/code/projects/sample-workspace/.claude/settings.json` | `PreToolUse` `Edit`, `PostToolUse` `Write\|Edit`, `SubagentStop` — **relative paths** (`.claude/hooks/kb-*.sh`), not `$CLAUDE_PROJECT_DIR` |

Observations for ccstack:
- Both `$CLAUDE_PROJECT_DIR` (unbraced, shell-form) and `${CLAUDE_PLUGIN_ROOT}` (braced) appear
  in the wild; both are valid in shell form.
- **`sample-workspace` uses bare relative paths.** These resolve against the hook process's cwd, which is
  fragile in worktrees and subdirectory sessions. A worthwhile ccstack lint: *"relative hook
  command — prefer `$CLAUDE_PROJECT_DIR/…`"*.
- `statusLine.refreshInterval` is documented as **seconds** (`integer, minimum 1`), yet this file
  uses `1000` — almost certainly written expecting milliseconds. Under the documented reading
  that is a ~17-minute refresh. **Real, live misconfiguration; exactly the class of thing the
  app should catch.** (Flagged as a suspected user error, not a verified doc bug.)

---

## 8. When hook changes take effect

| Where the hook lives | Applies when |
|---|---|
| `~/.claude/settings.json` | **Live** — file watcher picks it up mid-session |
| `.claude/settings.json` | **Live** |
| `.claude/settings.local.json` | **Live** |
| Managed policy settings | **Live** |
| Plugin `hooks/hooks.json` | **When the plugin is loaded or updated** — i.e. `/plugin` enable/disable, plugin update, or a new session. Editing a plugin's `hooks.json` in place does **not** live-reload. |
| Skill / agent frontmatter | When the component becomes active; cleaned up on exit |

Every settings change also fires the `ConfigChange` event with the matching `config_source`, and
that hook can **block** the change (except `policy_settings`, which is audit-only).

### 8.1 What ccstack should actually tell the user

Replace the blanket "hooks need a new session" chip with three honest states:

1. **Settings-file hook edited** → *"Applies immediately to running sessions."* No chip needed,
   or an informational one. (Caveat: a session started with `--bare` or `--safe-mode` never ran
   hooks at all and won't start.)
2. **Plugin's `hooks.json` edited in the truth repo** → *"Applies after the plugin reloads —
   `/reload-plugins` or a new session."*
3. **MCP server config changed** → *"Needs a new session."* (MCP, not hooks, is the surface that
   genuinely requires a restart.)

Claiming a restart is needed when it isn't is the same category of error as claiming one isn't
when it is: it trains the user to distrust the chip. This is a spec-affecting correction.

---

## 9. Security gates

| Control | Scope | Effect |
|---|---|---|
| `disableAllHooks` | any tier | Disables **all hooks and `statusLine` execution**. In managed settings, lower tiers cannot override it. Managed `disableAllHooks` "can only disable managed hooks" per the hooks doc — an ambiguity, see §11.5. |
| `allowManagedHooksOnly` | **managed only** | Blocks user, project, and plugin hooks; allows managed + SDK hooks. **Exception:** plugins force-enabled via `enabledPlugins` may still contribute hooks, so an org can distribute vetted hooks this way. |
| `allowedHttpHookUrls` | any tier, **merges** | Allowlist of URL patterns for `http` hooks (`*` wildcard). `undefined` = unrestricted, `[]` = block all HTTP hooks. Non-matching URLs are blocked. |
| `httpHookAllowedEnvVars` | any tier, **merges** | Allowlist of env var names interpolatable into HTTP hook headers. Effective set = intersection with each hook's own `allowedEnvVars`. `undefined` = no restriction — but a hook still needs its own `allowedEnvVars`, otherwise **no interpolation happens**. |
| `strictPluginOnlyCustomization` | **managed** | Array form can include `"hooks"` to block all non-plugin hook sources. `true` locks skills, agents, hooks, and mcp. |
| `disableSkillShellExecution` | any tier (best managed) | Disables inline `` !`…` `` shell in skills/commands — adjacent surface, not `hooks` proper. |
| **Workspace trust** | — | Hooks run arbitrary code from a project directory, so the trust dialog gates first-run execution. **Note: `-p` / non-TTY skips the trust dialog entirely**, and settings files failing validation are silently ignored in that mode. |
| `--safe-mode` / `CLAUDE_CODE_SAFE_MODE=1` | session | All customization disabled including hooks; managed policy still applies. |
| `--bare` / `CLAUDE_CODE_SIMPLE=1` | session | Skips hooks entirely. |

### 9.1 The security framing ccstack must adopt

Every hook is **arbitrary code execution triggered by Claude Code's own lifecycle**. A UI that
makes adding a hook feel like flipping a toggle is misleading. ccstack should:

- Show the **resolved command** verbatim before any enable/apply, never a summarized label.
- Show **provenance** (which file, which tier) on every hook row — the `/hooks` menu already
  labels User/Project/Local/Plugin/Session/Built-in, and ccstack should match that vocabulary.
- Treat plugin-provided hooks as **untrusted third-party code**; adopting a plugin's hook into
  the truth repo is a security decision, and the diff view is the right place to make it.
- Never auto-enable a hook as a side effect of enabling something else.
- Refuse to write an `http` hook whose URL is not covered by the effective `allowedHttpHookUrls`,
  or warn loudly that it will be blocked at runtime.

---

## 10. How ccstack must read, write, and validate hooks

### 10.1 Reading

1. Parse each source with a **strict JSON** parser (settings) or strict YAML frontmatter
   (skills/agents). All real files on this machine are strict JSON.
2. Normalize the two container shapes: settings `→ .hooks`, plugin file `→ .hooks` (dropping
   `description` into metadata). Emit one internal record per **handler** carrying
   `{event, matcherString, handler, sourceFile, sourceTier, pluginId?}`.
3. Build the effective set as the **union across all sources**, then apply the **composite
   per-type dedup keys in §3.8** — including the plugin/skill-root prefix, `if`, and `shell`.
   **Confidence: High (decompiled from the binary).** This supersedes the Medium-confidence
   caveat in `settings.md` §2.5; the merge no longer needs to be labeled as inferred.
   Validate the result against `claude --debug hooks`, which prints
   `Matched <N> unique hooks … (<M> before deduplication)` — a free oracle for this engine.
4. Resolve `${CLAUDE_PLUGIN_ROOT}` / `${CLAUDE_PLUGIN_DATA}` / `$CLAUDE_PROJECT_DIR` for display,
   but **keep the unresolved literal as the stored value**.
5. Preserve unknown handler fields (`rewakeMessage`, `rewakeSummary`, and whatever ships next) —
   the schema is a lagging snapshot.

### 10.2 Validating

Ordered from "must reject" to "should warn":

**Errors (block the write):**
- Unknown event name — `hooks` is `additionalProperties: false`.
- `hookMatcher` missing `hooks`, or carrying keys other than `matcher`/`hooks`.
- Handler missing its required discriminated fields (`command` for `command`, `url` for `http`,
  `server`+`tool` for `mcp_tool`, `prompt` for `prompt`/`agent`).
- `timeout` ≤ 0.

**Warnings (write, but flag):**
- `if` present on a **non-tool event** → the handler will never run. Silent no-op.
- `prompt`/`agent` handler on `SessionStart`/`Setup`; non-`command` handler on `ConfigChange`,
  `WorktreeCreate`, `WorktreeRemove`.
- `matcher` set on an event that ignores matchers (`Stop`, `UserPromptSubmit`, `PostToolBatch`,
  `CwdChanged`, `TeammateIdle`, `TaskCreated`, `TaskCompleted`, `WorktreeCreate`,
  `WorktreeRemove`, `MessageDisplay`).
- Matcher that will be **regex-evaluated** unintentionally — show which known tools/agents match,
  and suggest `^…$` anchoring.
- MCP matcher written as `mcp__server` without `.*` → matches nothing in a hook context.
- Hyphenated matcher + a `minimumVersion` below 2.1.195; comma-separated matcher below 2.1.191.
- `FileChanged` matcher containing hyphens, commas, or regex characters.
- Relative `command` path (the `sample-workspace` pattern) → suggest `$CLAUDE_PROJECT_DIR/…`.
- Plugin hook with a hardcoded absolute path instead of `${CLAUDE_PLUGIN_ROOT}`.
- `http` hook URL not matching the effective `allowedHttpHookUrls`.
- `http` hook using `$VAR` in headers with no `allowedEnvVars` → interpolation silently won't
  happen.
- `command` referencing a file that does not exist or is not executable — a cheap, high-value
  check ccstack can do that Claude Code does not.
- Hooks configured while `disableAllHooks` is true anywhere in the effective config → the whole
  set is inert. Surface this at the top of the hooks screen, loudly.

**Additional lints justified by binary evidence (§3.8, §5.1, §11.7, §11.10):**

- **`http` handler on `SessionStart` or `Setup`** → hard error. The binary filters these out
  silently; the hook will never run and the user gets no feedback. (§11.10)
- **Regex matcher that fails to compile** → error. An invalid pattern fails *closed* with only a
  debug log, silently disabling the hook. Compile every regex matcher at validation time. (§5.1)
- **Bare `mcp__<server>` matcher with no `__<tool>` segment** → warning, with the exact fix
  (`mcp__<server>__.*`). Reproduce Claude Code's own runtime warning at edit time. (§11.7)
- **Two handlers that collide on the §3.8 dedup key** → warning: one will be silently dropped.
  Show which one wins. Conversely, do *not* warn when handlers share a `command` but differ by
  `if`, `shell`, or plugin root — those legitimately coexist.

### 10.3 Writing

Same rules as `settings.md` §8.2 — minimal targeted mutation, key-order and formatting
preservation, atomic temp-file + rename in the same directory, never clobber unknown keys,
never write the managed tier. Additionally:

- **Never edit files under `~/.claude/plugins/cache/`.** That directory is regenerated on plugin
  update and any edit is silently lost. Editing a plugin hook means adopting the plugin into the
  truth repo — which is exactly the flow the spec already describes.
- When adding a handler to an existing event, append to the **existing** matching `hookMatcher`
  group if the matcher string is identical; only create a new group when the matcher differs.
  Blindly appending new groups produces duplicated fan-out that dedup will only partly hide.
- Because hooks live-reload, a write takes effect **immediately** in every running session. The
  dry-run/Errata diff is therefore not optional politeness — it is the only chance to review
  arbitrary code before it starts executing. Gate every hook write behind it.

### 10.4 Presenting the "when does this take effect" constraint

Per §8.1: three distinct states, not one. The effect-status chip should read the *source tier*
of the hook being edited and say the true thing. Where ccstack is unsure (plugin frontmatter
hooks, agent-scoped hooks), say "applies when the component next runs" rather than inventing a
guarantee.

---

## 11. Doc-vs-reality discrepancies and unverified items

### 11.1 **`cc-surface-facts.md` §4/§8: "Read once at launch. Editing hooks ⇒ new session required (no live reload)" is WRONG for 2.1.215**

The hooks documentation's locations table says settings-based hooks are loaded "At startup, live
reload", the settings doc lists `hooks` among live-reloading keys, and the existence of
`ConfigChange` (which fires on `user_settings` / `project_settings` / `local_settings` changes
mid-session and can block them) only makes sense if settings are watched. **Highest-impact
correction in this document.** Plugin `hooks.json` is the part that still needs a reload.

Not directly executed as a live A/B test (that would require mutating `~/.claude`, which was out
of scope). **Confidence: High**, from three independent documentation statements plus the
mechanism.

### 11.2 `cc-surface-facts.md` §4's event list is a small subset

It named `PreToolUse`, `PostToolUse`, `ConfigChange`, `InstructionsLoaded`. The real inventory is
**30 events** (§4). Notably absent from the old summary: the entire task/teams family
(`TaskCreated`, `TaskCompleted`, `TeammateIdle`), the worktree family, `PostToolBatch`,
`PermissionRequest`/`PermissionDenied`, `MessageDisplay`, `StopFailure`, `Elicitation`,
`ElicitationResult`, `CwdChanged`, `FileChanged`, `PostCompact`, `Setup`.

### 11.3 `rewakeMessage` / `rewakeSummary` are used in shipped first-party plugins but are NOT in the schema

The `command` variant of `hookCommand` is `additionalProperties: false`, so a strict validator
rejects Anthropic's own `security-guidance` plugin. **Reality wins: these fields are valid.**
ccstack must not reject them, and this is the clearest single proof that schema validation has to
be advisory rather than a gate.

### 11.4 `InstructionsLoaded` matcher support is self-contradictory

The schema description says *"Does not support matchers"*; the hooks doc's matcher table lists
load-reason values (`session_start`, `nested_traversal`, `path_glob_match`, `include`, `compact`)
for it. **Unresolved.** ccstack should accept a matcher, and warn that it may be ignored.

### 11.5 `disableAllHooks` managed semantics are ambiguous

The schema says: *"When true in managed settings, user and project-level `disableAllHooks` cannot
override it."* The hooks doc says: *"Managed `disableAllHooks` can only disable managed hooks."*
These describe different behaviors. **Unresolved — flag rather than model.**

### 11.6 ~~Hook merge granularity across scopes is not documented~~ — **RESOLVED**

Previously flagged as Medium confidence pending an empirical test. **Now settled at High
confidence by decompiling the matching function from the 2.1.215 binary — see §3.8.** Hooks are
a **union** across all scopes and plugins (`flatMap` over every source), then deduped per type
with a composite key that includes the plugin/skill root, `if`, and `shell`.

`settings.md` §2.5 should be updated to point here; its "Confidence: Medium" caveat on hook
merging is now superseded. No empirical A/B test is needed.

### 11.7 Bare `mcp__server` matches all tools in *permission rules* but not in *hook matchers*

Permissions doc: "`mcp__puppeteer` matches any tool provided by the `puppeteer` server."
Hooks doc: "Match all tools from server: append `.*` (**required**)." Same-looking string, two
different semantics depending on which field it sits in. A real trap for a UI that shares one
rule-input component between permissions and hooks — **do not share it.**

Claude Code considers this trap common enough to ship a dedicated warning, recovered verbatim
from the binary:

> ``Hook matcher `<m>` matches no tool (it is compared as an exact string). To match all tools
> from this server, use `<m>__.*`. See CHANGELOG v2.1.195.``

It fires only for matcher-supporting events, only once per distinct matcher per session, and
only when the matcher parses as a bare `mcp__<server>` with no `__<tool>` segment. **ccstack
should reproduce this check at edit time** — the CLI only surfaces it at runtime, and a hook
that silently never fires is the worst failure mode on this surface.

### 11.8 `cc-surface-facts.md` claims matcher objects with `when` — **they do not exist**

The summary sheet's §4 says matchers can be "matcher objects with `when`". There is no such
form. `$defs.hookMatcher` is `additionalProperties: false` with exactly `matcher` (string) and
`hooks` (array); `"when"` appears nowhere in a hook context in the binary; and no real config on
this machine uses it. The intended feature is almost certainly `if`, which is a **handler**
field, not a matcher field. Building a matcher-object editor would produce configs Claude Code
rejects outright.

### 11.9 The documented dedup rule is incomplete and wrong in two places

Docs: command hooks dedupe on `command`+`args`, HTTP on `url`, "others are not deduplicated."
Binary: `prompt`, `agent`, and `mcp_tool` **are** deduped; every key is prefixed by the
plugin/skill root; and `if` and `shell` participate in the key. See §3.8. Implementing the
documented rule would collapse the five distinct `if`-differentiated handlers in Anthropic's own
`security-guidance` plugin into one.

### 11.10 HTTP hooks are silently unsupported on `SessionStart` and `Setup`

§3.7's documented "command and mcp_tool only" understates it: the binary explicitly filters
`http` handlers out of these two events with a debug-level log. A user configuring an HTTP hook
on `SessionStart` gets no error — it simply never runs. **ccstack should reject this
combination at edit time.**

### 11.11 Not verified

- No hook was executed, added, or modified during this research; `~/.claude` was read-only
  throughout.
- Live-reload was reasoned from docs + mechanism, not observed.
- `Setup` is marked UNDOCUMENTED in the schema and has no dedicated docs page section beyond the
  matcher/type notes; its behavior is taken from the schema description and the hooks reference.
- The `agent` handler type is documented as experimental and may change.
- Whether `once` (skill/agent frontmatter) has any effect in settings files — assumed not.

---

## 12. Sources

- <https://code.claude.com/docs/en/hooks> (event reference, exit codes, matchers, output schema,
  security settings, environment)
- <https://code.claude.com/docs/en/hooks-guide> (`if` filter examples)
- <https://code.claude.com/docs/en/permissions> (hook/permission interaction, rule syntax reused
  by `if`)
- JSON Schema `hooks`, `$defs.hookMatcher`, `$defs.hookCommand`:
  <https://json.schemastore.org/claude-code-settings.json> (**follow the redirect** to
  `www.schemastore.org` or you get a 176-byte stub)
- Local, read-only:
  - `/Users/example/.claude/settings.json`
  - `/Users/example/.claude/settings.json.caudex-backup`
  - `/Users/example/.claude/plugins/cache/claude-plugins-official/superpowers/6.1.1/hooks/hooks.json`
  - `/Users/example/.claude/plugins/marketplaces/claude-plugins-official/plugins/security-guidance/hooks/hooks.json`
  - `/Users/example/.claude/plugins/marketplaces/claude-plugins-official/plugins/hookify/hooks/hooks.json`
  - `/Users/example/.claude/plugins/marketplaces/claude-plugins-official/plugins/learning-output-style/hooks/hooks.json`
  - `/Users/example/code/projects/{sample-untracked,sample-monorepo,sample-notes,sample-workspace}/.claude/settings.json`
- CLI (read-only): `claude --version` → `2.1.215`, `claude --help`, `claude doctor`
- **Binary (read-only static analysis):**
  `/Users/example/.local/share/claude/versions/2.1.215` (247 MB, commit `316ce99628e8`).
  Extracted via `python3` regex over a `latin-1` decode of the file — **read-only; the binary was
  never executed for this purpose and never modified.** Yielded: the canonical 30-event array
  (§4.0), the 18-event matcher-supporting set and 5-event `if`-eligible set (§4.0), the hook
  match/dedup function (§3.8), the two matcher-classification regexes (§5.1), the
  setting-source enum and label tables (§1.1), and the `mcp__server` runtime warning (§11.7).
  Reproduction snippets are inlined in §4.0 and §3.8.

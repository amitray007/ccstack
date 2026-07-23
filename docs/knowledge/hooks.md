# Hooks

> Shell/LLM/MCP handlers Claude Code runs at 30 lifecycle events — arbitrary code triggered by
> the agent's own loop · **Editable config** · **live** in settings files, **reload** for plugin hooks

## What it is

A hook is a handler attached to a named lifecycle **event**. When the event fires (a tool is about
to run, a prompt is submitted, a subagent starts, a file changes, …) Claude Code invokes every
matching handler and reads its output to decide whether to proceed, block, inject context, or
rewrite the action. There are **exactly 30 events** (§4 below — verified against the 2.1.215 binary,
which carries a literal 30-element event-name array) and **five file-configurable handler types**
plus two SDK-only types that never appear in a config file.

Hooks are the highest-consequence *editable* surface: **every hook is arbitrary code execution
wired into the agent's lifecycle.** Adding one is not like flipping a preference — it is granting
code the right to run on Claude Code's schedule. ccstack must show the resolved command verbatim and
its provenance before any enable/apply, and never auto-enable a hook as a side effect.

## Where it lives

| Location | Scope | Shareable | Loaded |
|---|---|---|---|
| `~/.claude/settings.json` | all projects | no | startup + **live reload** |
| `<cwd>/.claude/settings.json` | one project | yes, committed | startup + **live reload** |
| `<repo-root>/.claude/settings.local.json` | one project | no, gitignored | startup + **live reload** |
| Managed policy settings | organization | admin-controlled | startup + **live reload** |
| `<plugin>/hooks/hooks.json` | while the plugin is enabled | yes, bundled | **when the plugin is loaded/updated** |
| Skill / agent YAML frontmatter | that component's lifetime | yes, in the component file | while the component is active |

All sources **load together and merge as a union** (§ "How the data is structured"); they are not
an override chain. Hooks are **NOT** configurable from `.mcp.json`, `plugin.json`, or
`marketplace.json`. **Project hooks have no parent-directory fallback** — `hooks` loads from the
current working directory's `.claude/settings.json` only, unlike commands and output styles which
search cwd and its ancestors.

## Configuration

### The container shape

In a **settings file**, `hooks` is one key among ~125, mapping each event name to an array of
matcher-groups:

```jsonc
{
  "hooks": {
    "<EventName>": [                 // array of hookMatcher
      {
        "matcher": "Edit|Write",     // optional; §"Matchers"
        "hooks": [                   // required; array of hookCommand
          { "type": "command", "command": "prettier --write", "timeout": 5 }
        ]
      }
    ]
  }
}
```

- `hooks` is `additionalProperties: false` — **an unknown event name is a schema error.**
- `hookMatcher` is `additionalProperties: false`, requires `hooks`, and allows only `matcher` +
  `hooks`. **`matcher` is a STRING, never an object; there is no `when` key** (a matcher object
  carrying `when` is a hard schema error, refuting `cc-surface-facts.md` §4).

In a **plugin** (`<plugin>/hooks/hooks.json`) the same object is the file's *entire* content, one
level up, and may carry a top-level `description` string. Its script paths must use
**`${CLAUDE_PLUGIN_ROOT}`** — the cache path embeds the version
(`~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`), so a hardcoded path breaks on every
update. Companions: `${CLAUDE_PLUGIN_DATA}` (survives updates), `${user_config.*}` (exec form only).

| | settings file | plugin `hooks/hooks.json` |
|---|---|---|
| Root | `hooks` is one key among many | the file's entire content |
| Extra keys | n/a | `description` (string) accepted at root |
| Path refs | `$CLAUDE_PROJECT_DIR`, absolute | **`${CLAUDE_PLUGIN_ROOT}`** required |
| Lifetime | live-reloaded | reloaded when plugin loads/updates |
| Disable | edit the file | disable the plugin in `enabledPlugins` |

In **skill/agent frontmatter** the same structure is expressed as YAML. Scoped to the component's
lifetime; cleaned up on exit. For subagents, `Stop` hooks are auto-converted to `SubagentStop`. The
`once` field (run once per session then self-remove) is available **only** here, not in settings.

### The handler types (`$defs.hookCommand`)

**Five file-configurable types**, discriminated by `type`, each `additionalProperties: false`.
Fields common to all: `type` (required const), `timeout` (number > 0, seconds — defaults differ per
type, lowered to 30s on `UserPromptSubmit` and 10s on `MessageDisplay`), `if`
(permission-rule-syntax filter, **only evaluated on the five tool events**), `statusMessage`
(spinner text).

| Type | Required fields | Notable fields | Default timeout |
|---|---|---|---|
| **`command`** (dominant) | `command` (minLength 1) | `args` (exec form — no shell, no glob/pipe expansion, placeholders need no quoting), `async`, `asyncRewake` (wakes model on exit 2), `shell` (`bash`\|`powershell`) | **600s** |
| **`http`** | `url` | `headers` (with `$VAR` interpolation), `allowedEnvVars` (if unset, **no interpolation at all**) | 600s |
| **`mcp_tool`** | `server`, `tool` | `input` (with `${tool_input.file_path}`, `${cwd}` substitution); server must be already-connected | 600s |
| **`prompt`** (LLM single-turn) | `prompt` (`$ARGUMENTS` = hook input JSON) | `model`, `continueOnBlock` | **30s** |
| **`agent`** (multi-turn, experimental) | `prompt` | `model` — spawns a subagent with Read/Grep/Glob | **60s** |

The **6th and 7th types — `callback` and `function` — are SDK-internal.** They appear in the dedup
ordering recovered from the binary (command → prompt → agent → http → mcp_tool → **callback →
function**) but are **never file-configurable**; ccstack will never read or write them, and never
dedupes on them. So the honest count is *five that a user can author*, seven that exist.

**Schema-vs-reality:** the `command` variant is `additionalProperties: false`, yet Anthropic's own
`security-guidance` plugin ships **`rewakeMessage`** and **`rewakeSummary`** alongside `asyncRewake`.
A strict validator rejects Anthropic's own plugin. **Reality wins — ccstack must preserve unknown
handler fields, never reject on schema grounds.**

**Type availability per event:** `SessionStart`/`Setup` accept `command` + `mcp_tool` only (and the
binary *additionally* strips `http` here, silently); `ConfigChange`/`WorktreeCreate`/`WorktreeRemove`
are **command-only**.

### Matchers

| `matcher` value | Interpreted as |
|---|---|
| `"*"`, `""`, or omitted | match everything |
| only letters, digits, `_`, `-`, spaces, `,`, `\|` | **exact string or list**: `Bash`, `Edit\|Write`, `Edit, Write` |
| any other character | **JavaScript regex, unanchored** (`RegExp.prototype.test`) |

Footguns: `Edit.*` matches `Edit` *and* `NotebookEdit` (unanchored) — use `^Edit$`. An **invalid
regex fails closed** (no match) with only a debug log — a typo silently disables the hook. MCP tools
need `mcp__server__.*` to match all of a server's tools; a bare `mcp__server` matches **nothing** in
a hook matcher (yet matches everything in a *permission* rule — a genuine asymmetry). Version gates:
hyphens in the exact-match set need v2.1.195+; comma+whitespace separators need v2.1.191+ (both
satisfied at 2.1.215). `FileChanged` uses a narrower set (letters, digits, `_`, `|` — no hyphens/
commas) and is **literal only, never regex**.

`if` is a **handler** field distinct from `matcher`, applying permission-rule syntax to the tool
call — **only on `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`,
`PermissionDenied`.** On any other event a handler carrying `if` is dropped with a debug log and
**never runs** — a silent no-op ccstack should flag.

### Execution contract

| Exit | Meaning | Effect |
|---|---|---|
| `0` | success | stdout parsed as JSON output |
| `2` | **blocking error** | stderr used; blocks per event |
| any other (incl. `1`) | non-blocking error | stderr shown, execution continues |

**Only exit 2 blocks** (exception: `WorktreeCreate`, where *any* non-zero fails creation). An
`http` hook **cannot block via status code** — it must return 2xx + JSON with
`decision: "block"`/`permissionDecision: "deny"`. Universal JSON output fields (all events):
`continue`, `stopReason`, `suppressOutput`, `systemMessage`, `terminalSequence`. Context injection
goes through `hookSpecificOutput.additionalContext`. **Limit: 10,000 chars per output string**
(beyond that it is saved to a file and only a preview shown).

## How the data is structured and exposed

### On-disk — a real example from this machine

`/Users/maverick/.claude/settings.json` (the owner's live user scope, harvested read-only):

```json
{
  "hooks": {
    "SubagentStart": [
      {
        "matcher": "tldraw-offline",
        "hooks": [
          {
            "type": "command",
            "command": "sh '/Users/maverick/skills/tldraw-offline/inject-server-context.sh' SubagentStart"
          }
        ]
      }
    ]
  }
}
```

This one hook is a textbook case for two ccstack lints: the matcher `tldraw-offline` **contains a
hyphen** (exact-match on 2.1.195+, but regex-evaluated on older versions — a "minimum version"
lint), and the command is an **absolute path** to a user script (good — not the fragile relative
form some project hooks use). The richest real example is Anthropic's `security-guidance` plugin,
whose `PostToolUse`/`Bash` group holds **five `command` handlers differentiated purely by `if`**
(`Bash(git commit:*)`, `Bash(git push:*)`, `Bash(gt create:*)`, `Bash(gt modify:*)`,
`Bash(gt submit:*)`), each with `asyncRewake`, `rewakeMessage`, `rewakeSummary`.

### How ccstack's type model represents it — `app/server/src/core/effective-config.ts`

Hooks do **not** flow through the generic scalar/array/object merge. `classifyKey("hooks")` returns
the dedicated `"hooks-union"` class, which routes to `computeEffectiveHooks` and throws if anyone
tries to run it through `computeEffectiveKey`:

```ts
export interface HookHandler {
  type: string;
  command?: string;
  url?: string;
  if?: string;
  [k: string]: unknown;          // unknown fields (rewakeMessage, …) preserved
}
export interface HookMatcherEntry { matcher?: string; hooks: HookHandler[]; }

export interface EffectiveHookHandler {
  event: string;
  matcher: string | undefined;
  handler: HookHandler;
  source: ProvenanceSource;      // the tier THIS handler came from
}
```

The union+dedup engine, quoted from the module:

```ts
function hookDedupKey(event: string, matcher: string | undefined, h: HookHandler): string {
  return JSON.stringify({
    event,
    matcher: matcher ?? null,
    type: h.type,
    command: h.command ?? null,
    url: h.url ?? null,
    if: h.if ?? null,            // <-- the load-bearing field the docs omit
  });
}
```

`computeEffectiveHooks(sources, event)` walks `SETTINGS_PRECEDENCE` highest-first, `flatMap`s every
tier's matcher-groups into individual handlers, and dedupes on the composite key. Each surviving
handler keeps **its own tier's provenance** — because hooks are a union, there is no single "winning"
source for the event. The tier is a `ProvenanceSource`: `policySettings | flagSettings |
localSettings | projectSettings | userSettings` — Claude Code's own vocabulary, reused verbatim.

### HTTP surface — `app/server/src/index.ts`

**None yet.** `index.ts` exposes only the config-root, project-context, and **skills** routes. The
hooks engine (`computeEffectiveHooks`) is built and unit-tested in `effective-config.ts` but is
**not wired to any `/api/hooks` route** — there is no hooks screen. This is the honest build status.

### The merge / resolution rules — union with a composite dedup key

This is the fact that most changes ccstack's effective-hooks count, and it **refutes the docs**:

1. All matcher-groups for an event, from **every source**, are concatenated and flattened — a
   **UNION**, not an override. Higher precedence does not replace lower.
2. Dedup is **per type** with a composite key. The docs say command hooks dedupe on `command`+`args`
   and "others are not deduplicated." Binary reality: **`prompt`, `agent`, and `mcp_tool` ARE
   deduped**; every key is **prefixed by the plugin/skill root** (two plugins shipping a byte-
   identical command **both run**); and **`if` and `shell` participate in the key.**
3. Consequence: keying on `command`+`args` alone (as documented) collapses `security-guidance`'s
   five `if`-differentiated handlers into one — under-reporting by four. ccstack's `hookDedupKey`
   includes `if` precisely so it never regresses to that.

`claude --debug hooks` prints `Matched <N> unique hooks … (<M> before deduplication)` — the one
free oracle for this engine, and the cheapest acceptance test ccstack has.

## How ccstack handles it

- **Tier:** Editable config (`SURFACE_TIER.hooks = "EditableConfig"`; the `"hooks"` `SurfaceKind`
  is kept distinct from `"settings"` for UI grouping, though hooks physically live inside
  `settings.json`).
- **Effect timing:** **live** for settings-file hooks — they are watched and reload mid-session
  (D4; proven by `ConfigChange` firing on mid-session edits). **Only plugin `hooks.json` needs a
  reload** (`/reload-plugins` or a new session). The effect chip must distinguish these two, not
  show one pessimistic "new session" label. Skill/agent frontmatter hooks apply "when the component
  next runs."
- **Toggle:** there is no single "hooks" key — a hook is a handler nested inside `hooks.<Event>[]`.
  Enabling/disabling means editing that array through W1's dry-run → apply.
- **Reads:** parse each source strictly (JSON for settings, YAML frontmatter for skills/agents),
  emit one record per handler `{event, matcher, handler, sourceTier, pluginId?}`, then build the
  union and apply the composite dedup. Resolve `${CLAUDE_PLUGIN_ROOT}` etc. for **display** but keep
  the unresolved literal as the stored value.
- **Writes:** minimal targeted mutation, key-order/format preserving, atomic temp-file + rename;
  never clobber unknown keys, never write the managed tier, **never edit files under
  `~/.claude/plugins/cache/`** (regenerated on update — edits are silently lost). Append to an
  existing matcher-group when the matcher string is identical rather than creating a duplicate group.
  Because hooks live-reload, the dry-run diff is the **only** chance to review arbitrary code before
  it starts executing — gate every hook write behind it.

## Honest constraints

- **The documented dedup rule is wrong.** `prompt`/`agent`/`mcp_tool` are deduped; the plugin/skill
  root and `if` and `shell` are part of the key. Implementing the documented rule silently collapses
  distinct handlers. (`hooks.md` §3.8, §11.9)
- **Matcher objects with `when` do not exist.** Conditional per-handler logic is `if`, a handler
  field. Building a matcher-object editor produces configs Claude Code rejects outright.
- **`if` on a non-tool event never runs** — silent no-op. **HTTP hooks on `SessionStart`/`Setup` are
  silently stripped** — never run, no error. Both warrant an edit-time lint.
- **An invalid regex matcher fails closed** with only a debug log — compile every regex matcher at
  validation time.
- **`mcp__server` vs `mcp__server__.*`** means opposite things in a hook matcher vs a permission
  rule — do **not** share one rule-input component between the two surfaces.
- **Security gates layer on top:** `disableAllHooks` (any tier; also disables `statusLine`),
  `allowManagedHooksOnly` (managed), `allowedHttpHookUrls` / `httpHookAllowedEnvVars` (merge across
  tiers), `strictPluginOnlyCustomization`, plus `--safe-mode`/`--bare` which skip hooks entirely.
  If `disableAllHooks` is true anywhere effective, **the whole set is inert** — surface that loudly
  at the top of the screen. Workspace trust gates first-run execution (but `-p`/non-TTY skips the
  trust dialog).
- **A live misconfiguration in the corpus:** `thoughts/.claude/settings.json` sets
  `statusLine.refreshInterval: 1000` where the schema documents seconds — a ~17-minute refresh if
  read literally. Exactly the class of thing the app should catch.

## Build status

**Built for settings and plugin inventory.** `/api/hooks` and the Hooks screen enumerate all 30
events and five file-configurable handler types with matcher, source, effect timing, and lint
details. Project and local settings handlers can be added, edited, or removed through a reviewed
minimal JSON change; `disableAllHooks` provides the non-destructive whole-scope switch. Plugin
handlers remain read-only and are labelled as requiring `/reload-plugins`. HTTP header values and
other hidden handler fields never leave the server.

Still pending: frontmatter-scoped hooks, a fully deduplicated effective execution preview, and
managed-policy lock visualization.

## Source

`docs/formats/hooks.md` (§3.8 merge/dedup, §4 the 30-event inventory, §5 matchers, §6 execution
contract, §7.1 the live `SubagentStart` hook, §9 security gates, §11 doc-vs-reality). Decision D4
(live effect, not new-session). Type model: `app/server/src/core/effective-config.ts`
(`computeEffectiveHooks`, `hookDedupKey`, `classifyKey`), `app/server/src/core/surface.ts`
(`SURFACE_TIER.hooks`).

### Appendix — the complete 30-event inventory

Verified against the 2.1.215 binary's literal 30-element array. **Blocks** = can exit-2 or a JSON
decision stop the action.

| Event | Fires | Matcher | Blocks |
|---|---|---|---|
| `SessionStart` | session begins/resumes | `startup`,`resume`,`clear`,`compact` | No |
| `SessionEnd` | session terminates | reason values | No |
| `Setup` | `--init`/`--maintenance` in `-p` | `init`,`maintenance` | No |
| `UserPromptSubmit` | before prompt is processed | none | **Yes** (blocks + erases prompt) |
| `UserPromptExpansion` | typed command expands to a prompt | command/skill name | **Yes** |
| `Stop` | Claude finishes responding | none | **Yes** (prevents stop) |
| `StopFailure` | turn ends on an API error | error-type values | No (output ignored) |
| `MessageDisplay` | while assistant text is shown | none | No (replaces on-screen text only) |
| `Notification` | Claude Code emits a notification | notification-type values | No |
| `PreToolUse` | before a tool executes | tool name | **Yes** (`permissionDecision`, `updatedInput`) |
| `PostToolUse` | after a tool succeeds | tool name | **Yes** (`updatedToolOutput`) |
| `PostToolUseFailure` | after a tool fails | tool name | **Yes** |
| `PostToolBatch` | after a parallel batch resolves | none | **Yes** (stops the loop) |
| `PermissionRequest` | a permission dialog appears | tool name | **Yes** (`decision.behavior`, `recordRule`) |
| `PermissionDenied` | auto-mode classifier denied a call | tool name | No (`retry`) |
| `SubagentStart` | a subagent is spawned | agent type | No |
| `SubagentStop` | a subagent finishes | agent type | **Yes** |
| `TaskCreated` | a task is created | none | **Yes** (rolls back creation) |
| `TaskCompleted` | a task is marked complete | none | **Yes** |
| `TeammateIdle` | an agent-team teammate goes idle (experimental) | none | **Yes** (keeps it working) |
| `InstructionsLoaded` | a CLAUDE.md/rule is loaded | load-reason values* | No (audit only) |
| `ConfigChange` | settings/skills change mid-session | source values | **Yes** except `policy_settings` (command-only) |
| `PreCompact` | before context compaction | `manual`,`auto` | **Yes** |
| `PostCompact` | after compaction | `manual`,`auto` | No |
| `CwdChanged` | working directory changes | none | No |
| `FileChanged` | a **watched** file changes | literal filenames only | No |
| `WorktreeCreate` | a worktree is created | none | **Yes** (any non-zero fails; command-only) |
| `WorktreeRemove` | a worktree is removed | none | No (command-only) |
| `Elicitation` | MCP server requests input | MCP server name | **Yes** |
| `ElicitationResult` | after the user responds, before it returns | MCP server name | **Yes** |

\* `InstructionsLoaded` matcher support is self-contradictory in the docs (schema says "does not
support matchers"; the matcher table lists load-reason values) — accept a matcher, warn it may be
ignored.

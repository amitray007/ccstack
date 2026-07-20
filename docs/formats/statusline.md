# Format reference — Status line (`statusLine`, `subagentStatusLine`)

> Validated against **Claude Code 2.1.215**. Schemas are **verbatim zod definitions** extracted
> from the binary with `strings -a`; the stdin payload in §3 is a **real capture** from a live
> sandboxed TUI session, not a doc transcription. Behaviour (exit codes, stderr, multi-line, ANSI)
> was tested in a `CLAUDE_CONFIG_DIR` sandbox (technique: `merge-semantics-tests.md` §1) with the
> user's live config proven unchanged.
>
> **No local corpus.** No `statusLine` key exists in `~/.claude/settings.json` (whose only keys are
> `agentPushNotifEnabled, alwaysThinkingEnabled, effortLevel, enabledPlugins, env,
> extraKnownMarketplaces, hooks, inputNeededNotifEnabled, model, permissions,
> remoteControlAtStartup, skipDangerousModePermissionPrompt, skipWorkflowUsageWarning, verbose,
> voiceEnabled, worktree`). `~/.claude/powerline/` exists but holds only `locks/` and `usage/` —
> no script, no config. **The user has no status line configured.** Scripts below are from the
> official docs or written by me in the sandbox, labelled accordingly.
>
> Primary source: <https://code.claude.com/docs/en/statusline>

---

## 1. Settings schema — verbatim from the binary

```js
statusLine: S.object({
  type:    S.literal("command"),
  command: S.string(),
  padding: S.number().optional(),
  refreshInterval: S.number().min(1).optional().catch(void 0)
    .describe("Re-run the status line command every N seconds in addition to event-driven updates"),
  hideVimModeIndicator: S.boolean().optional()
    .describe("Hide the built-in `-- INSERT --` / `-- VISUAL --` indicator below the prompt. …")
}).optional()
```

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `type` | `"command"` | yes | — | **Only legal value.** `S.literal` — no other type exists in 2.1.215 |
| `command` | string | yes | — | Script path or inline shell command; runs **in a shell** |
| `padding` | number | no | `0` | Extra horizontal spacing in chars; *relative* indent, added to built-in spacing |
| `refreshInterval` | number ≥ 1 | no | unset | Re-run every N seconds **in addition to** event triggers. `.catch(void 0)` → an invalid value silently becomes unset |
| `hideVimModeIndicator` | boolean | no | `false` | Suppress built-in `-- INSERT --` when your script renders `vim.mode` itself |

`~` in `command` is expanded (docs use `~/.claude/statusline.sh`). Prefer absolute paths in
generated config — ccstack knows the real path.

### 1.1 `subagentStatusLine` — a strictly smaller schema

```js
subagentStatusLine: S.object({
  type: S.literal("command"),
  command: S.string()
}).optional()
  .describe("Custom per-subagent status line shown in the agent panel; receives row context as JSON on stdin")
```

**It has only `type` and `command`** — no `padding`, no `refreshInterval`, no
`hideVimModeIndicator`. ccstack must use a *separate, narrower* form for it; reusing the
`statusLine` editor would emit keys the schema rejects.

The brief asked about "`subagentStatusLine` from plugins". Both keys are **plugin-contributable**:
the binary's plugin-settings pick-list is `_nd = ["agent","subagentStatusLine"]`, i.e. a plugin's
settings may contribute `subagentStatusLine` (and `agent`) and nothing else. Note **`statusLine`
itself is not in that list** — a plugin cannot set the main status line.

Both keys are in the **executable-config trust list**, alongside the other "this setting runs
code" keys:

```js
dRl = ["apiKeyHelper","awsAuthRefresh","awsCredentialExport","fileSuggestion",
       "gcpAuthRefresh","otelHeadersHelper","processWrapper","proxyAuthHelper",
       "statusLine","subagentStatusLine"]
```

**This is a security surface, and ccstack must treat it as one.** Writing `statusLine` is writing
an arbitrary command that Claude Code executes repeatedly, unattended, in the user's shell. Treat
it exactly like a hook: show the full command, require explicit confirmation, and never silently
migrate it between scopes. (`subagentStatusLine`'s per-row payload could not be captured — see §8.)

## 2. Config example (mine, executed in sandbox)

```json
{
  "statusLine": {
    "type": "command",
    "command": "/absolute/path/to/sl.sh"
  }
}
```

Docs' inline-command form, avoiding a script file entirely:

```json
{
  "statusLine": {
    "type": "command",
    "command": "jq -r '\"[\\(.model.display_name)] \\(.context_window.used_percentage // 0)% context\"'",
    "padding": 2
  }
}
```

## 3. The stdin payload — real capture

Captured by pointing `statusLine.command` at a script that did `cat > payload.json`, in a
sandboxed TUI session (headless `-p` mode never runs the status line — see §5).

```json
{
  "session_id": "5e4279b8-e62e-47cd-b96b-09ab8d00f6ad",
  "transcript_path": "…/lab/cfg/projects/-private-tmp-…-lab-proj/5e4279b8-….jsonl",
  "cwd": "…/scratchpad/lab/proj",
  "effort": { "level": "high" },
  "model": { "id": "claude-opus-4-8[1m]", "display_name": "Opus 4.8 (1M context)" },
  "workspace": {
    "current_dir": "…/scratchpad/lab/proj",
    "project_dir": "…/scratchpad/lab/proj",
    "added_dirs": []
  },
  "version": "2.1.215",
  "output_style": { "name": "default" },
  "cost": {
    "total_cost_usd": 0, "total_duration_ms": 59682, "total_api_duration_ms": 0,
    "total_lines_added": 0, "total_lines_removed": 0
  },
  "context_window": {
    "total_input_tokens": 0, "total_output_tokens": 0,
    "context_window_size": 1000000,
    "current_usage": null, "used_percentage": null, "remaining_percentage": null
  },
  "exceeds_200k_tokens": false,
  "fast_mode": false,
  "thinking": { "enabled": true }
}
```

Three things this real capture proves that a schema dump cannot:

- **Absent keys are genuinely absent, not null.** `session_name`, `prompt_id`, `vim`, `agent`,
  `pr`, `worktree`, `rate_limits`, `workspace.git_worktree`, `workspace.repo` are all missing from
  a valid payload. A consumer using `.field` without a guard breaks on a *normal* session.
- **`current_usage` / `used_percentage` / `remaining_percentage` are `null`** before the first API
  call — a distinct case from absent, requiring `// 0`-style fallbacks.
- **`context_window_size` was `1000000`**, not the documented 200000 default — never hardcode it,
  and never assume `exceeds_200k_tokens` means "nearly full" (it is a fixed 200k threshold
  regardless of actual window size; here the window is 5× that).

### 3.1 Full field reference

| Field | Presence | Description |
|---|---|---|
| `session_id` | always | Unique session identifier |
| `session_name` | **absent** unless `--name`/`/rename` set, or an AI title exists. Default display names (`my-app-3f`) do **not** populate it | Session name |
| `prompt_id` | **absent** until first user input; ≥ 2.1.196 | UUID of the prompt being processed; matches OTel `prompt.id` |
| `transcript_path` | always | Path to the session `.jsonl` |
| `cwd` | always | Same value as `workspace.current_dir` |
| `version` | always | Claude Code version |
| `model.id`, `model.display_name` | always | Note `id` can carry a suffix: `claude-opus-4-8[1m]` |
| `workspace.current_dir` | always | Preferred over `cwd` |
| `workspace.project_dir` | always | Launch dir; differs from `cwd` if cwd changed |
| `workspace.added_dirs` | always (`[]`) | From `/add-dir` / `--add-dir` |
| `workspace.git_worktree` | **absent** in main tree | Worktree name for any linked git worktree |
| `workspace.repo.{host,owner,name}` | **absent** outside a repo or with no `origin` | Parsed from the `origin` remote |
| `output_style.name` | always | `"default"` when none set |
| `cost.total_cost_usd` | always | Client-side estimate; **resets to $0 on `/clear`** (≥ 2.1.211) |
| `cost.total_duration_ms` / `total_api_duration_ms` | always | Wall-clock / API wait |
| `cost.total_lines_added` / `total_lines_removed` | always | Lines changed |
| `context_window.total_input_tokens` / `total_output_tokens` | always | **Current context, not session totals** (changed in 2.1.132) |
| `context_window.context_window_size` | always | 200000, or 1000000 for extended-context models |
| `context_window.used_percentage` / `remaining_percentage` | **nullable** | Pre-calculated; input-only formula |
| `context_window.current_usage` | **nullable** | `{input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens}`; null before first call and after `/compact` |
| `exceeds_200k_tokens` | always | **Fixed 200k threshold**, independent of window size |
| `fast_mode` | always | Fast mode on |
| `effort.level` | **absent** if model lacks effort | `low\|medium\|high\|xhigh\|max`. Ultracode reports as `xhigh` |
| `thinking.enabled` | always | Extended thinking on |
| `rate_limits.{five_hour,seven_day}.{used_percentage,resets_at}` | **absent** for non-Pro/Max, and until the first API response; each window independently absent | `resets_at` is Unix epoch seconds |
| `vim.mode` | **absent** unless vim mode on | `NORMAL\|INSERT\|VISUAL\|VISUAL LINE` |
| `agent.name` | **absent** unless `--agent`/agent settings | Agent name |
| `pr.{number,url}` | **absent** until an open PR is found; removed on merge/close | Mirrors the PR footer badge |
| `pr.review_state` | independently absent | `approved\|pending\|changes_requested\|draft` |
| `worktree.{name,path}` | **absent** outside `--worktree` sessions | Active worktree |
| `worktree.{branch,original_branch}` | absent for hook-based worktrees | Git branches |
| `worktree.original_cwd` | with `worktree` | Dir before entering the worktree |

`used_percentage` is computed from **input tokens only**
(`input_tokens + cache_creation_input_tokens + cache_read_input_tokens`), excluding output. Match
that formula if computing it yourself.

## 4. Exit code, stdout, stderr — tested, and the failure mode is silent

Tested by pointing `statusLine` at scripts with controlled exits and asserting the fixture first.

| Script behaviour | Rendered? | User-visible error? | Debug log |
|---|---|---|---|
| `exit 0`, 2 lines stdout, ANSI colour, text on stderr | **Yes**, both lines, colour applied | none | `StatusLine […] stderr: note to stderr` (DEBUG), `completed with status 0` (DEBUG) |
| `exit 3`, stdout `STDOUT_SHOWN`, stderr text | **No — the row vanished entirely** | **none** | `stderr: STDERR_HIDDEN?` (DEBUG), `completed with status 3` (**WARN**) |

The contract:

- **Only stdout renders.** stderr is captured to the debug log and never displayed.
- **Non-zero exit suppresses the whole row** — stdout is discarded even though it was produced.
- **Failure is invisible without `--debug`.** A broken status line looks identical to no status
  line. This is a genuine ccstack value-add: *offer a "test this status line" action that runs the
  command with a synthetic payload and shows exit code, stdout, and stderr.*

Rendering confirmed in-session (sandbox TUI, `exit 0` case) — the row sits **below the input box**,
above the footer, one terminal row per output line:

```
  LINE1_OK                                                     Debug
  LINE2_GREEN
  ⏸ manual mode on · ← for agents
```

**Output capabilities:** multi-line (one row per line), ANSI colour (`\033[32m` — verified green
rendered), and OSC 8 hyperlinks (Cmd/Ctrl+click; needs iTerm2/Kitty/WezTerm — not tested).

**Terminal width:** `tput cols` does **not** work — output is captured, not attached to a TTY.
Claude Code sets **`COLUMNS`** and **`LINES`** env vars before running the script (≥ 2.1.153).

## 5. When it runs — performance constraints

Triggers: after each new assistant message, after `/compact`, on permission-mode change, and on
vim-mode toggle. Plus every `refreshInterval` seconds if set.

- **Debounced at 300 ms** — rapid changes batch into one run.
- **In-flight runs are cancelled** when a new update arrives.
- **Does not consume API tokens** — runs locally.
- **Temporarily hidden** during autocomplete, help menu, and permission prompts.
- **Script edits don't apply until the next triggering interaction.**
- **Never runs in headless `-p` mode** — verified: an identical config that rendered in the TUI
  produced no invocation at all under `claude -p`. ccstack cannot validate a status line by
  shelling out to `-p`; it must run the command itself.

Because triggers go quiet while the main session is idle (e.g. waiting on background subagents),
`refreshInterval` is the documented fix for clocks and externally-sourced data.

Performance guidance for ccstack's editor: this runs on every assistant message, so a slow command
(network call, cold interpreter) directly degrades the UI. Warn on commands that look expensive,
and surface measured runtime in the test action.

## 6. Effect timing

| Change | When it applies | Confidence |
|---|---|---|
| `statusLine` settings key | **Live** — settings are watched; visible on the next triggering interaction | High (`settings.md` §3.13 lists `statusLine` as live-watched) |
| Editing the script file | Next triggering interaction; no restart | High (docs) |
| `refreshInterval` | Live, same as above | Medium — not separately tested |

No `/clear` and no restart needed — unlike `outputStyle`. ccstack's copy should say "applies on
your next message", which is both accurate and reassuring.

## 7. `/statusline` command

`/statusline <natural language>` asks Claude Code to generate a script (written into `~/.claude/`)
and update settings automatically. Removal is also natural-language (`/statusline delete`,
`/statusline clear`). There is a bundled **`statusline-setup` agent** (visible in this session's
agent roster: *"Use this agent to configure the user's Claude Code status line setting"*, tools
`Read, Edit`) that implements it.

Relevant to ccstack: the command is *generative*, so scripts in the wild will be
Claude-authored, unversioned, and living outside any truth repo. Adopting them into the repo — and
noticing when `~/.claude/statusline.sh` drifts from the adopted copy — is a real use case.

## 8. Doc-vs-reality

| # | Claim | Reality | Impact |
|---|---|---|---|
| 1 | Docs describe rendering but not failure | **Non-zero exit silently suppresses the entire row**; stderr is debug-log-only | **High.** Motivates a test/preview action |
| 2 | `subagentStatusLine` barely covered | Confirmed present, schema is **only `{type, command}`** — no `padding`/`refreshInterval`/`hideVimModeIndicator` | **High.** Needs its own narrower form |
| 3 | Plugin status lines unclear | Plugin settings may contribute **`subagentStatusLine`** (and `agent`) only — `statusLine` is **not** plugin-contributable | Medium |
| 4 | `context_window_size` "200000 by default" | Real capture showed `1000000` on a normal session | Medium. Never hardcode |
| 5 | Status line implied always active | **Never runs under `-p`** | Medium. Blocks the obvious validation shortcut |

**Could not verify:** the `subagentStatusLine` per-row payload shape (the docs say "receives row
context as JSON on stdin" but do not document its fields, and I could not trigger a subagent row in
the sandbox). ccstack should treat that payload as **unknown** and not offer field autocomplete for
it until it is captured. Also unverified: OSC 8 hyperlink rendering, `padding` visual effect, and
Windows/PowerShell behaviour.

## 9. How ccstack must READ this

1. Read `statusLine` and `subagentStatusLine` from the merged settings chain, keeping
   **provenance** (`userSettings`/`projectSettings`/`localSettings`/…) — these execute code, so
   "which file did this come from" is a security question.
2. They are **plain scalar-ish objects**: higher scope replaces wholesale (they are not open maps,
   so the per-key deep-merge rule from `merge-semantics-tests.md` §2 does not apply here).
   Confidence: Medium-High — inferred from the closed `S.object` shape, not separately tested.
3. Resolve `command` to a real path where it names a script (expand `~`), and report whether that
   file **exists and is executable**. A `statusLine` pointing at a missing or non-executable script
   is inert *and silent* — a drift check worth having.
4. Detect the plugin-contributed `subagentStatusLine` case and show it as plugin-provided, not
   user-authored.

## 10. How ccstack must WRITE this

- **Treat `statusLine` as an executable-config key — same class as hooks.** Show the exact command,
  require explicit confirmation, and never migrate it between scopes silently.
- Write **absolute paths**, not `~`, in generated config.
- Use a **separate narrower editor for `subagentStatusLine`** (only `type` + `command`).
- **Ship a "Test" action.** Run the command with a synthetic payload (use the §3 capture as the
  fixture — it is a real one) and display exit code, stdout, stderr, and elapsed time. This is the
  single highest-value thing ccstack can add here, because Claude Code itself gives no feedback.
- Script files are ccstack-owned and safe to write. `~/.claude/statusline.sh` generated by
  `/statusline` is *not* ccstack-authored — adopt it into the truth repo before managing it, and
  flag drift.
- Validate before writing: `type` must be `"command"`; `refreshInterval` must be ≥ 1 (an invalid
  value is silently dropped by `.catch(void 0)`, so ccstack should reject it loudly rather than let
  Claude Code discard it quietly).

---

### Verification note

Payload capture, exit-code, stderr, multi-line, and ANSI tests were run against a real 2.1.215
binary in a `CLAUDE_CONFIG_DIR` sandbox, driven through a pseudo-terminal (the status line does not
run headless). Each fixture script was printed and asserted before its probe, per the method rule
in `merge-semantics-tests.md`. `~/.claude/settings.json` was byte-identical before and after
(sha256 `245c86278723f7d63272…`), and no `statusLine` key was ever written to the user's real
config.

# Status line

> A shell command Claude Code runs repeatedly to render the row under the prompt · **Editable config** · **live**

## What it is

`statusLine` is a settings object whose `command` Claude Code executes — in a shell, unattended,
after every assistant message — feeding it a JSON snapshot of the session on stdin and rendering
its **stdout** as the row beneath the input box. It is an **executable-config surface**: writing
`statusLine` is writing arbitrary code Claude Code will run on a loop, so ccstack must treat it
exactly like a hook (show the full command, require explicit confirmation, never migrate it between
scopes silently).

The failure mode is the whole reason this is a ccstack value-add: **a non-zero exit suppresses the
entire row, silently.** A broken status line looks identical to no status line, with no error
anywhere unless you run `--debug`. ccstack can offer a "test this status line" action that Claude
Code itself does not.

**No local corpus.** No `statusLine` key exists in `~/.claude/settings.json` on this machine; the
user has no status line configured. Examples below are from the docs or written-and-executed in a
`CLAUDE_CONFIG_DIR` sandbox; the §payload capture is a real one.

## Where it lives

`statusLine` and `subagentStatusLine` are **settings keys**, valid at any scope (user / project /
local / managed), resolved through the merge chain. `command` typically points at a script
(`~/.claude/statusline.sh` by convention); `~` is expanded. `subagentStatusLine` may also be
**plugin-contributed** — the plugin settings pick-list is `["agent","subagentStatusLine"]`.
**`statusLine` itself is not plugin-contributable.**

## Configuration

`statusLine` — verbatim schema (`type` is the only legal value of its field):

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `type` | `"command"` | yes | — | Only legal value in 2.1.215 |
| `command` | string | yes | — | Script path or inline shell; runs **in a shell** |
| `padding` | number | no | `0` | Extra horizontal chars; relative indent |
| `refreshInterval` | number ≥ 1 | no | unset | Re-run every N seconds **in addition to** event triggers; an invalid value silently becomes unset (`.catch(void 0)`) |
| `hideVimModeIndicator` | boolean | no | `false` | Suppress the built-in `-- INSERT --` when your script renders `vim.mode` itself |

`subagentStatusLine` is a **strictly smaller** schema — only `{ type, command }`, no `padding` /
`refreshInterval` / `hideVimModeIndicator`. ccstack must use a separate, narrower form for it, or
it will emit keys the schema rejects.

Both keys sit in the **executable-config trust list** alongside `apiKeyHelper`, `awsAuthRefresh`,
`fileSuggestion`, `processWrapper`, etc.

### The stdin payload — real capture, full field reference

Claude Code pipes a JSON snapshot to the command on stdin. A real capture (sandbox TUI session):

```json
{
  "session_id": "5e4279b8-…", "transcript_path": "…/5e4279b8-….jsonl",
  "cwd": "…/proj", "version": "2.1.215",
  "model": { "id": "claude-opus-4-8[1m]", "display_name": "Opus 4.8 (1M context)" },
  "workspace": { "current_dir": "…/proj", "project_dir": "…/proj", "added_dirs": [] },
  "output_style": { "name": "default" },
  "cost": { "total_cost_usd": 0, "total_duration_ms": 59682, "total_lines_added": 0, "…": 0 },
  "context_window": { "context_window_size": 1000000, "current_usage": null,
                      "used_percentage": null, "total_input_tokens": 0 },
  "exceeds_200k_tokens": false, "fast_mode": false, "thinking": { "enabled": true },
  "effort": { "level": "high" }
}
```

| Field | Presence | Notes |
|---|---|---|
| `session_id`, `transcript_path`, `cwd`, `version` | always | `cwd` == `workspace.current_dir` |
| `session_name` | **absent** unless `--name`/`/rename` or an AI title exists | default display names don't populate it |
| `prompt_id` | **absent** until first input (≥ 2.1.196) | matches OTel `prompt.id` |
| `model.id` / `model.display_name` | always | `id` can carry a suffix — `claude-opus-4-8[1m]` |
| `workspace.project_dir` / `added_dirs` | always | `added_dirs` from `/add-dir` |
| `workspace.git_worktree` | **absent** in main tree | worktree name for a linked worktree |
| `workspace.repo.{host,owner,name}` | **absent** outside a repo / no `origin` | parsed from `origin` |
| `output_style.name` | always | `"default"` when none set |
| `cost.total_cost_usd` | always | client estimate; **resets to $0 on `/clear`** (≥ 2.1.211) |
| `context_window.total_input_tokens` / `total_output_tokens` | always | **current context, not session totals** (2.1.132) |
| `context_window.context_window_size` | always | 200000, or **1000000** for extended-context models — never hardcode |
| `context_window.used_percentage` / `remaining_percentage` | **nullable** | pre-calc; **input tokens only** |
| `context_window.current_usage` | **nullable** | null before first call and after `/compact` |
| `exceeds_200k_tokens` | always | **fixed 200k threshold**, independent of window size |
| `fast_mode`, `thinking.enabled` | always | |
| `effort.level` | **absent** if model lacks effort | `low\|medium\|high\|xhigh\|max`; ultracode → `xhigh` |
| `rate_limits.{five_hour,seven_day}` | **absent** for non-Pro/Max and until first response | `resets_at` is epoch seconds |
| `vim.mode` | **absent** unless vim on | `NORMAL\|INSERT\|VISUAL\|VISUAL LINE` |
| `agent.name` | **absent** unless `--agent`/agent settings | |
| `pr.{number,url,review_state}` | **absent** until an open PR is found | removed on merge/close |
| `worktree.{name,path,branch,original_branch,original_cwd}` | **absent** outside `--worktree` | |

Three things the real capture proves that a schema dump cannot: absent keys are genuinely **absent,
not null** (`vim`, `agent`, `pr`, `rate_limits` all missing from a *normal* payload — a consumer
using `.field` unguarded breaks on an ordinary session); the usage fields are **null** before the
first API call (distinct from absent, needing `// 0` fallbacks); and `context_window_size` was
`1000000`, so never hardcode 200000.

## How the data is structured and exposed

### On-disk shape

There is no status-line file format — the config *is* the `statusLine` object inside a
`settings.json`, plus the script file `command` points at. Two surfaces, then: the settings key
(the object) and the script (an ordinary executable file).

### ccstack's type model

The scanner has a dedicated `SurfaceKind` for it (`app/server/src/core/surface.ts`):

```ts
kind: "statusline"          // SurfaceKind
tier: "EditableConfig"      // SURFACE_TIER["statusline"]
```

The `statusLine` / `subagentStatusLine` keys themselves live inside settings and resolve through
`app/server/src/core/effective-config.ts`. They are **closed `S.object` shapes, not open maps**, so
they classify as **`scalar-override`**: the highest-precedence tier that defines the key wins
wholesale — the per-key deep-merge that applies to `env`/`skillOverrides` does **not** apply here.
`computeEffectiveKey(sources, "statusLine")` returns the winning object plus its `winningSource`
`ProvenanceSource`. Because these keys execute code, provenance ("which file did this come from") is
a security question, not a nicety.

Effect timing is expressed with the `EffectStatus` shape (`app/server/src/core/diff.ts`):
`{ timing: "live", label: "applies on your next message" }`.

### HTTP surface

`GET /api/statusline` returns resolved main/subagent objects, all source opinions, provenance, and
validation. Mutation preview/apply routes set or remove the selected scoped value. There is no
"Test" route: ccstack does not execute an untrusted configured command during inspection.

## How ccstack handles it

- **Tier:** Editable config, but an **executable-config** one — treat like a hook.
- **Effect timing:** **live.** `statusLine` is a live-watched settings key (`settings.md` §3.13);
  the change shows on the next triggering interaction. No `/clear`, no restart — copy should say
  "applies on your next message". (Contrast `outputStyle`, which needs `/clear`.)
- **Reads:** resolve `statusLine` and `subagentStatusLine` from the merged chain **with
  provenance**; resolve `command` to a real path (expand `~`) and report whether it exists and is
  executable; detect the plugin-contributed `subagentStatusLine` case.
- **Writes:** write **absolute paths** not `~`; use a separate narrower editor for
  `subagentStatusLine`; validate `type === "command"` and `refreshInterval >= 1` **loudly** (an
  invalid interval is silently dropped by `.catch(void 0)`). Never migrate between scopes silently.

## Honest constraints

- **Non-zero exit suppresses the whole row, invisibly.** Only stdout renders; stderr goes to the
  debug log and is never shown. This is the highest-value thing ccstack can add: a **Test** action
  that runs the command against the real §payload fixture and shows exit code, stdout, stderr, and
  elapsed time.
- **You cannot validate a status line by shelling out to `claude -p`** — it **never runs headless**
  (verified: an identical config that rendered in the TUI produced no invocation under `-p`).
  ccstack must run the command itself.
- **`tput cols` does not work** — output is captured, not attached to a TTY. Claude Code sets
  **`COLUMNS`** and **`LINES`** env vars instead (≥ 2.1.153). The editor's advice must reflect this.
- **It runs on every assistant message** (debounced 300 ms, in-flight runs cancelled), so a slow
  command — network call, cold interpreter — directly degrades the UI. Warn on expensive-looking
  commands and surface measured runtime in the Test action. Triggers go quiet while the session is
  idle, which is what `refreshInterval` exists to fix.
- **`subagentStatusLine`'s per-row payload shape is unknown** — the docs say only "receives row
  context as JSON on stdin" and it could not be captured. Treat it as unknown; do not offer field
  autocomplete for it.
- **`/statusline <natural language>` generates scripts** (via the bundled `statusline-setup`
  agent), so scripts in the wild are Claude-authored, unversioned, and outside any truth repo.
  Adopting `~/.claude/statusline.sh` into the repo and flagging drift is a real use case — but that
  file is not ccstack-authored, so adopt before managing.
- **`disableAllHooks: true` also disables `statusLine` execution.** A status line that vanished may
  be a hooks-disabled policy, not a broken script — surface the cause.

## Build status

**Built.** `core/statusline.ts`, the statusline routes, and the Statusline screen expose main and
subagent configuration with scope provenance, validation, and reviewed set/remove operations.
Empty configurations render an explicit create path. ccstack deliberately does not execute an
untrusted statusline command merely to preview it.

## Source

`docs/formats/statusline.md` (§1 schema + trust list, §3 the real payload, §4 the silent-exit
contract, §5 run triggers, §6 live timing, §9–§10 read/write). Cross-refs: `settings.md` §3.8
(`statusLine`/`subagentStatusLine` rows) & §3.13 (live class), `hooks.md` (executable-config
parallel), `surface-inventory.md` §2.2b (tier).

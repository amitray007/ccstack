# Format reference — Scheduled tasks, routines, and `/loop`

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: official docs (`scheduled-tasks`, `routines`, `desktop-scheduled-tasks`)
> cross-checked against the 2.1.215 Mach-O binary (`strings -a`; 82 `routine` references)
> and the live corpus, including `~/.claude.json`. **Everything read-only. No scheduled
> task, routine, or cron was created at any point** — per the brief, nothing was left
> armed to fire later.

**Headline for ccstack: of the three scheduling tiers, exactly one has an editable config
file on disk, and it is not the one you would guess.** §2 is the summary; §7 is the
verdict table.

---

## 1. Three different things share the word "scheduled"

| | **Routines** (cloud) | **Desktop scheduled tasks** (local) | **`/loop` + cron tools** (session) |
|---|---|---|---|
| Runs on | Anthropic cloud | Your machine | Your machine |
| Requires machine on | No | **Yes** | **Yes** |
| Requires open session | No | No | **Yes** |
| Persists across restarts | Yes | Yes | Restored on `--resume` if unexpired |
| Local file access | No (fresh clone) | **Yes** | **Yes** |
| Minimum interval | **1 hour** | 1 minute | 1 minute |
| Permission prompts | None (fully autonomous) | Configurable per task | Inherits session |
| **Stored where** | **Anthropic servers** | **`~/.claude/scheduled-tasks/<name>/SKILL.md`** + app-managed metadata | **Session transcript / in-memory** |
| Created by | `/schedule`, claude.ai, Desktop | Desktop app **only** | `/loop`, `CronCreate` |
| **ccstack can edit?** | **No** — server-side | **Partly** — the `SKILL.md` body only (§4.3) | **No** — runtime |

The user's global CLAUDE.md notes *"Claude crons/monitors are session-scoped: they fire
only while a session is open and idle, and recurring jobs expire after ~7 days."*
**That is exactly right for tier 3, and exactly wrong for tiers 1 and 2** — which did not
exist in this form when that note was written. Both survive session exit; routines survive
the machine being off entirely. Worth correcting in the operating manual.

## 2. Config vs runtime state — the answer

| Surface | Kind | ccstack |
|---|---|---|
| Routines (cloud) | **Server-side state.** No local representation at all | **Read nothing, write nothing.** Not in scope |
| `routineFiredWatermark` in `~/.claude.json` | **Runtime state** — a notification bookmark | **Never write.** §5 |
| Desktop `~/.claude/scheduled-tasks/<name>/SKILL.md` | **Config**, officially editable — prompt only | **Read; write only the body.** §4.3 |
| Desktop schedule / folder / model / enabled | **App-managed state**, not in the file | **Never write.** §4.3 |
| `/loop` + `CronCreate` tasks | **Session runtime.** Never touches disk as config | **Out of scope** |
| `loop.md` (`.claude/` or `~/.claude/`) | **Config** — a plain prompt file | **Safe to read and write.** §6 |
| `lspRecommendation*`-style counters | runtime | see `lsp.md` §6 |

Only **two** files here are legitimately ccstack-writable: `loop.md`, and the body of a
Desktop task's `SKILL.md`. Everything else is either on Anthropic's servers or is state a
live process owns.

## 3. Tier 1 — Routines (cloud)

A routine is *"a saved Claude Code configuration: a prompt, one or more repositories, and
a set of connectors,"* executing on Anthropic-managed infrastructure. Triggers:
**scheduled**, **API** (HTTP POST to a per-routine `/fire` endpoint), and **GitHub**
events. One routine may combine all three.

**Routines have no local file representation.** Verified: no `routines` directory, no
routines key in `~/.claude.json` beyond the watermark (§5), and the CLI path fetches over
the network (`[routine-fired] fetchTriggers failed:`). Managed at
`claude.ai/code/routines`; `/schedule` (alias `/routines`) is a **thin remote client**.

### 3.1 Schedule format

Presets in the web form (hourly / daily / weekdays / weekly); a **cron expression** via
`/schedule update` in the CLI. **Minimum interval is one hour — anything more frequent is
rejected.** Times entered local, converted to UTC. A deterministic per-routine stagger
delays runs a few minutes.

One-off runs fire once, then the routine auto-disables and shows as **Ran**. One-off runs
are exempt from the daily routine cap but consume normal subscription usage.

### 3.2 Availability gates

`/schedule` is **hidden** (`Unknown command: /schedule`) when:

- Auth is a Console API key or a cloud provider (Bedrock / GCP Agent Platform / Foundry).
  `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, or `apiKeyHelper` in settings.json take
  precedence over a claude.ai login and thus break it.
- `DISABLE_TELEMETRY`, `DO_NOT_TRACK`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, or
  `DISABLE_GROWTHBOOK` is set in the shell **or in a settings `env` block** — these
  disable feature-flag fetching, which `/schedule` depends on.
- Inside a Claude Code on the web session.

> **A settings key ccstack may already surface can silently remove a command.** If
> ccstack's editor lets a user set `env.DISABLE_TELEMETRY`, it should warn that `/schedule`
> disappears. This is a genuine cross-surface interaction worth a named check.

Team/Enterprise Owners can disable routines org-wide (server-side, not overridable
locally): *"Routines are disabled by your organization's policy."*

### 3.3 Security: `<routine-fire-payload>`

API-trigger `text` *"arrives wrapped in a `<routine-fire-payload>` block that labels it as
untrusted data and tells Claude not to follow instructions inside it unless the routine's
own prompt says to."* The same wrapping applies to **Run now** text.

This is the **explicit untrusted-data envelope that channels and monitors appear to lack**
(`channels.md` §9, `monitors.md` §8.1). Routines got the strongest treatment of the three
— a useful data point when reasoning about the others.

Routines run with **no permission prompts at all** and act as the user: commits and PRs
carry their GitHub identity; connector actions use their linked accounts.

## 4. Tier 2 — Desktop scheduled tasks

Local tasks created from the Desktop app's **Routines → New routine → Local**. Desktop
checks the schedule **every minute while the app is open**; the machine must be awake.

### 4.1 The on-disk surface

**This is the one real config file in this document.** Per the official docs:

> *"To edit a task's prompt on disk, open `~/.claude/scheduled-tasks/<task-name>/SKILL.md`
> (or under `CLAUDE_CONFIG_DIR` if set). The file uses YAML frontmatter for `name` and
> `description`, with the prompt as the body. Changes take effect on the next run.
> Schedule, folder, model, and enabled state are not in this file: change them through the
> Edit form or ask Claude."*

| Property | Value |
|---|---|
| Path | `~/.claude/scheduled-tasks/<task-name>/SKILL.md` (respects `CLAUDE_CONFIG_DIR`) |
| Directory name | Task name **lowercased and kebab-cased**; unique across tasks |
| Format | `SKILL.md` — YAML frontmatter (`name`, `description`) + Markdown body = the prompt |
| In the file | `name`, `description`, prompt body |
| **Not** in the file | **schedule, folder, model, enabled state, permission mode, worktree flag** |
| Effect timing | **Next run.** No restart needed |

That it is a `SKILL.md` is a real structural insight: **a Desktop scheduled task is
modelled as a skill**, so ccstack's existing skill frontmatter parser
(`skills.md`) reads it directly. Deleting a task offers *"Also delete files on disk"*,
which removes the `SKILL.md` and associated data.

> **No example on this machine.** `~/.claude/scheduled-tasks/` **does not exist** — the
> user has never created a Desktop scheduled task. The schema above is from the official
> docs, not observation. Confidence: **Medium-High** (documented precisely and
> unambiguously, but unverified locally). ccstack must handle the directory being absent
> as the normal case.

### 4.2 Scheduling, misses, and permissions

Presets: **Manual** (Run now only), Hourly, Daily, Weekdays, Weekly. Custom intervals via
natural language to Claude. Minimum 1 minute. Deterministic per-task stagger.

**Missed runs:** on app start or wake, Desktop checks the last **seven days** and starts
**exactly one** catch-up run for the most recently missed time, discarding older ones. A
daily task that missed six days runs once. Hence the docs' advice to put time guardrails
in the prompt itself — *"A task scheduled for 9am might run at 11pm."*

**Permissions:** per-task permission mode, plus allow rules from `~/.claude/settings.json`.
A task in Ask mode that needs an unapproved tool **stalls until answered**. Per-task
"always allow" approvals accumulate and are revocable from the task detail page.
Org-`ask` connector tools and `requiresUserInteraction` MCP tools prompt every time and
stall each run.

> **A settings-file change can unstall or stall scheduled runs**, since
> `~/.claude/settings.json` allow rules apply. Another genuine cross-surface effect for
> ccstack to note on the permissions editor.

### 4.3 What ccstack may write

| Target | Verdict |
|---|---|
| `SKILL.md` **body** (the prompt) | **Writable.** Officially sanctioned; takes effect next run |
| `SKILL.md` frontmatter `name` / `description` | **Read-only in practice.** The directory name is the identity and the app holds matching metadata; renaming risks desync. Confidence: **Medium** — untested |
| Schedule / folder / model / enabled / permission mode | **Not writable.** Not in the file (§4.1) |
| Creating a task directory by hand | **Do not.** The app owns registration; a `SKILL.md` with no app-side record is unlikely to fire, and I could not test it |
| Deleting a task directory | **Do not.** Use the app's delete, which also archives sessions |

**Treat `~/.claude/scheduled-tasks/` as read-mostly**: list tasks, show prompts, offer
prompt-body editing, and state plainly that schedule and enablement live in the Desktop
app. This is honest and still useful — the prompt is the part users actually iterate on.

### 4.4 CLI vs Desktop

**Desktop scheduled tasks are Desktop-only.** The 2.1.215 CLI binary contains
`scheduled-tasks` only as an internal MCP-server name in the list
`["cowork","workspace","session-info","mcp-registry","plugins","scheduled-tasks","dispatch","ide"]`
— i.e. the app-side namespace the CLI knows *of*. **I found no `update_scheduled_task`
tool string in the CLI binary at all**, despite the docs describing it as available to a
running scheduled task. Conclusion: that tool exists in the **Desktop app's** tool
surface, not the CLI's. Confidence: **High** that it is absent from the 2.1.215 CLI;
**Medium** on the exact reason.

Practical upshot: on a CLI-only machine — which this one appears to be, given the missing
directory — Desktop scheduled tasks are inert. ccstack should render the section as
"Desktop app feature" rather than showing an empty list that looks like a bug.

## 5. `routineFiredWatermark` — runtime state, do not touch

Live on this machine:

```json
"routineFiredWatermark": "2026-05-09T14:26:27.261Z"
```

Extracted control flow:

```js
if (da() || ta() || !Wo() || !et("tengu_surreal_dali", !1) || !Qi("allow_remote_sessions")) return
let gdS = bt().routineFiredWatermark
if (gdS === void 0) {
  let meI = new Date().toISOString()
  pr(t => t.routineFiredWatermark !== void 0 ? t : { ...t, routineFiredWatermark: meI })
  return
}
;(async () => {
  let _dS
  try { _dS = await ufs() } catch (h) { C(`[routine-fired] fetchTriggers failed: ${h}`, {level:"warn"}); return }
  let { fired: O8a, nextWatermark: ydS } = n3f(_dS, gdS)
  if (O8a.length === 0) return
  …  // tengu_routine_fired_notification_shown
})()
```

Semantics, unambiguous from the code:

| Aspect | Finding |
|---|---|
| Purpose | **Notification bookmark.** "Which cloud routine runs have I already told the user about?" |
| Not | A schedule, a routine definition, or anything that causes a routine to run |
| Initialization | First eligible session with the key absent sets it to **now** and returns — deliberately suppressing a backlog of old notifications on first use |
| Steady state | Fetch triggers → `n3f(triggers, watermark)` → `{fired, nextWatermark}` → notify if non-empty → advance |
| Gated by | Feature flag `tengu_surreal_dali` **and** `allow_remote_sessions` |
| Location | `~/.claude.json`, top level |

**Consequences for ccstack, both directions:**

- **Rewinding it spams the user** with notifications for every routine run since that time.
- **Advancing it silently suppresses** notifications the user should have seen.
- It is rewritten by any live session, so a read-modify-write race destroys it —
  the general `~/.claude.json` hazard (`README.md` §1.3, `mcp.md` §6).

**Verdict: pure runtime state. ccstack must never write it, and should not display it as
configuration.** If shown at all, show it as diagnostics: *"last routine notification
check."* It is also a **negative signal for routines** — its presence means only that the
notification path initialized, **not** that any routine exists.

## 6. Tier 3 — `/loop`, cron tools, and `loop.md`

Session-scoped scheduling. **Tasks live in the conversation and stop when you start a new
one.** `--resume` / `--continue` restore unexpired tasks: recurring ones within 7 days of
creation, one-shots whose time has not passed. **Background Bash and monitor tasks are
never restored.**

### 6.1 Mechanics

`CronCreate` / `CronList` / `CronDelete`, standard **5-field cron**
(`minute hour day-of-month month day-of-week`) with `*`, values, `*/n`, ranges, and lists.
**No extended syntax** — `L`, `W`, `?`, and name aliases like `MON`/`JAN` are unsupported.
Day-of-week `0` or `7` = Sunday. When both day-of-month and day-of-week are constrained,
a date matches if **either** does (vixie-cron semantics). All times **local**.

| Property | Value |
|---|---|
| Task ID | 8 characters |
| Max per session | **50** |
| Scheduler tick | every second; fires **between turns**, never mid-response |
| Missed fires | **No catch-up.** Fires once on idle, not once per missed interval |
| Recurring expiry | **7 days** — fires one final time, then deletes itself |
| Jitter | Recurring: up to **+30 min** (or half the interval if sub-hourly). One-shots at `:00`/`:30`: up to **90 s early**. Derived from the task ID, so stable |
| Kill switch | `CLAUDE_CODE_DISABLE_CRON=1` disables the scheduler, the cron tools, and `/loop` |

**The jitter avoidance trick is worth surfacing**: schedule at `3 9 * * *` rather than
`0 9 * * *` and the one-shot jitter does not apply.

Since v2.1.196 a scheduled fire only runs skills Claude may invoke itself. Built-ins
(`/permissions`, `/model`, `/clear`), `disable-model-invocation: true` skills, skills
withheld by `skillOverrides` or a `Skill` deny rule, and MCP prompts **arrive as plain
text instead of executing**. That is a direct `skillOverrides` × scheduling interaction —
a skill set to `off` in ccstack silently degrades a user's existing loop to inert text.

Self-paced mode (`/loop` with no interval) picks 1–60 minutes per iteration. Claude ends
it via `ScheduleWakeup` with `stop: true` (v2.1.202+); before that, only failing to
reschedule ended a loop. If an iteration neither reschedules nor stops, one fallback
wakeup fires ~20 minutes later and the loop ends. On Bedrock / GCP / Foundry, a
no-interval prompt runs on a fixed **10-minute** schedule instead.

### 6.2 `loop.md` — the one clean config file

| Path | Scope |
|---|---|
| `.claude/loop.md` | Project — **wins** when both exist |
| `~/.claude/loop.md` | User — applies where no project file exists |

Plain Markdown, no required structure, replacing the built-in maintenance prompt for a
**bare** `/loop`. Ignored whenever a prompt is supplied. **Edits take effect on the next
iteration**, so it can be refined while a loop runs. **Content beyond 25,000 bytes is
truncated.** Not read at all on Bedrock / GCP / Foundry.

> **Neither file exists on this machine** — `~/.claude/loop.md` is absent. No live example.

**This is the safest writable surface in this document**: a single Markdown file, no
frontmatter, first-match-wins precedence, live-reloading, with a documented size cap.
It behaves like a memory file (`memory.md`) and ccstack can treat it that way.

## 7. Verdict table — user-configurable vs runtime-owned

| Surface | Configurable? | ccstack |
|---|---|---|
| Cloud routines | Yes, but **server-side only** | Out of scope. Link to `claude.ai/code/routines` |
| `routineFiredWatermark` | **No — runtime** | Never write. Diagnostics only |
| Desktop task `SKILL.md` **body** | **Yes**, officially | Read + edit prompt body; next-run effect |
| Desktop task schedule/folder/model/enabled | **No — app-managed** | Read-only; direct users to the Desktop app |
| `/loop` + cron tasks | **No — session runtime** | Out of scope |
| `loop.md` | **Yes** | **Full read/write.** Safest surface here |
| `CLAUDE_CODE_DISABLE_CRON` | Yes, env var | Writable via settings `env`; warn that it removes `/loop` and the cron tools |

## 8. Doc vs reality

| # | Claim | Source | Reality on 2.1.215 | Impact |
|---|---|---|---|---|
| 1 | "Claude crons are session-scoped and expire after ~7 days" | user's global CLAUDE.md | **True for `/loop` only.** Routines (cloud) and Desktop tasks both survive session exit; routines survive the machine being off | **High** — the operating manual predates two of the three tiers |
| 2 | `routineFiredWatermark` relates to routine scheduling | plausible from the name | **False.** A notification bookmark; touching it spams or silences the user | **High** — a tempting, harmful write |
| 3 | Scheduled tasks are stored in `~/.claude.json` | plausible | **False.** Cloud = server; Desktop = `~/.claude/scheduled-tasks/<name>/SKILL.md`; `/loop` = session | High |
| 4 | `update_scheduled_task` is available | routines/desktop docs | **Not present in the 2.1.215 CLI binary.** Desktop-app tool surface | Medium — do not document it as CLI-reachable |
| 5 | `/schedule` is always available | — | Hidden by API-key auth **or** any of four telemetry env vars, including ones set via settings `env` | Medium — cross-surface |
| 6 | Scheduled fires run any skill | pre-2.1.196 behaviour | Since **2.1.196**, `skillOverrides`-withheld and non-model-invocable skills arrive as **plain text** | Medium — direct `skillOverrides` interaction |

## 9. ccstack READ / WRITE guidance

### READ

| Source | Path | Notes |
|---|---|---|
| Desktop tasks | `~/.claude/scheduled-tasks/<name>/SKILL.md` | **Absent here.** Parse with the existing skill-frontmatter reader |
| Project loop prompt | `<project>/.claude/loop.md` | Wins over user scope |
| User loop prompt | `~/.claude/loop.md` | **Absent here** |
| Routine notification bookmark | `~/.claude.json` → `routineFiredWatermark` | Diagnostics only; **never write** |
| Cron kill switch | settings `env.CLAUDE_CODE_DISABLE_CRON` | Ordinary settings read |

### WRITE

| Action | Verdict |
|---|---|
| `loop.md` (either scope) | **Allowed.** Warn past 25,000 bytes |
| Desktop `SKILL.md` body | **Allowed**, with "takes effect next run" |
| Desktop `SKILL.md` frontmatter | **Avoid** — identity/desync risk (§4.3) |
| Create/delete a task directory | **No** — app-owned registration |
| `routineFiredWatermark` | **Never** |
| Cloud routines | **No local path exists** |
| `CLAUDE_CODE_DISABLE_CRON` | Allowed via settings `env`, with a warning |

### Effect timing

| Change | Takes effect |
|---|---|
| `loop.md` edit | **Next loop iteration** — live, no restart |
| Desktop `SKILL.md` body edit | **Next run** of that task |
| Desktop schedule change | Immediately, via the app |
| `CLAUDE_CODE_DISABLE_CRON` | **New session** (env vars are process-scoped) |
| Cloud routine edit | Next trigger, server-side |

## 10. What I could not verify

- **Anything about Desktop scheduled tasks empirically.** `~/.claude/scheduled-tasks/`
  does not exist here. All §4 claims are documentation-derived. Confidence **Medium-High**
  — precisely documented, entirely unobserved.
- **Whether a hand-created task directory is picked up** by the Desktop app. Testing
  meant creating something that fires later; the brief forbade it.
- **Routine storage internals** — server-side and out of reach by design.
- **`n3f`, the watermark diff function.** Its inputs/outputs are clear from the call site;
  the internal comparison is not. Enough to establish "do not write it."
- **Whether `routineFiredWatermark` is ever cleared** on logout or account switch.
- **`/loop` runtime behaviour.** Running one would have armed a recurring task in a live
  session. Not attempted; §6 is docs plus binary strings.

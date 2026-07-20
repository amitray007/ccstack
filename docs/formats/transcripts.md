# Format Reference — Session Transcripts & Runtime State

> Validated 2026-07-20 against Claude Code **2.1.215** on this machine.
> Mapped by direct inspection of `~/.claude/` (410 session files, 82,569 records sampled).
> **No official documentation exists for any format on this page.** Everything here is
> reverse-engineered from live data and is therefore *unstable across CLI versions*. Treat every
> schema below as observed-not-contracted.
>
> **All content redacted.** This documents structure only.

---

## 1. `~/.claude/projects/<encoded>/` — the path-encoding rule

### The rule, derived and tested

```
encoded_dir = re.sub(r'[^A-Za-z0-9]', '-', absolute_path)
```

Every character outside `[A-Za-z0-9]` — including `/`, `.`, `_`, and spaces — becomes a single
`-`. There is no collapsing of runs: `/Users/x/.claude` → `-Users-x--claude` (two dashes, from
`/` then `.`).

**Test result: 36 matched, 0 mismatched** across every project directory on this machine for which
a `cwd` could be recovered from its transcripts. Confirming cases:

| Real path | Encoded directory |
|-----------|-------------------|
| `/Users/maverick/code/projects/ccstack` | `-Users-maverick-code-projects-ccstack` |
| `/Users/maverick/.claude/projects` | `-Users-maverick--claude-projects` |
| `/private/tmp` | `-private-tmp` |
| `/Users/maverick/code/projects/etsy-python-sdk` | `-Users-maverick-code-projects-etsy-python-sdk` |

The leading `-` is just the encoding of the leading `/`.

### The encoding is LOSSY — do not try to invert it

`-` is the image of `/`, `.`, `_`, and space alike, so decoding is ambiguous:
`-Users-maverick-code-projects-etsy-python-sdk` could decode to `etsy-python-sdk`,
`etsy_python_sdk`, or `etsy.python.sdk`. **ccstack must never reconstruct a path from a directory
name.** Get the real path from the `cwd` field inside a session record (present on 100% of
`user`, `assistant`, `attachment`, and `system` records), or by encoding known paths forward and
matching.

### Worktrees: the directory is NOT always `encode(cwd)`

Three directories did not match `encode(cwd)`. They are all git worktrees:

| Directory | `cwd` in its records |
|-----------|----------------------|
| `-Users-maverick-code-projects-orpheus--claude-worktrees-privacy-mode` | `/Users/maverick/code/projects/orpheus` |
| `-Users-maverick-code-projects-orpheus--claude-worktrees-feat-workbench-panes` | `/Users/maverick/code/projects/orpheus` |
| `-Users-maverick-code-projects-silo--claude-worktrees-feat-mcp-oauth` | `/Users/maverick/code/projects/silo` |

The directory name encodes the **worktree path**
(`/Users/maverick/code/projects/orpheus/.claude-worktrees/privacy-mode` →
`…orpheus--claude-worktrees-privacy-mode`, the double dash being `/` + `.`), while `cwd` records
the **git common root**. Note `/Users/maverick/code/projects/orpheus/.claude-worktrees/privacy-mode`
no longer exists on disk — the directory outlives the worktree.

So the rule is: **the transcript directory is `encode(session's actual working directory)`, but
`cwd` inside records is the git root.** These diverge in worktrees, which the owner uses heavily.
Any ccstack grouping by project must group on `cwd`, not on directory name, or one repo's sessions
scatter across four directories.

This also explains the auto-memory rule in `memory.md` §5: memory is keyed by **git repo**, so all
worktrees of a repo share one memory dir — which is why 21 memory dirs exist under 50 project
dirs, and why memory dirs sit only under the *root* project directories, never the worktree ones.

### Directory contents

```
~/.claude/projects/<encoded>/
├── <session-uuid>.jsonl            # the transcript (one per session)
├── <session-uuid>/                 # optional per-session sidecar directory
│   ├── subagents/
│   │   ├── agent-<name>-<hash>.jsonl        # subagent's own transcript
│   │   └── agent-<name>-<hash>.meta.json    # subagent metadata
│   └── tool-results/
│       └── toolu_<id>.txt                   # overflowed tool output
└── memory/                         # auto memory (see memory.md §5)
    ├── MEMORY.md
    └── <topic>.md
```

Counts here: 50 project dirs · 410 session `.jsonl` files · 148 `subagents/` dirs ·
81 `tool-results/` dirs · 21 `memory/` dirs.

The `.jsonl` basename equals the session UUID, and every record in the file carries that same
`sessionId` — verified on both ccstack sessions. So the filename is a reliable session key.

### `subagents/` — metadata worth having

`agent-<name>-<hash>.meta.json` is small and non-sensitive apart from `description`/`prompt`:

```json
{
  "agentType": "fmt-mcp-memory",
  "description": "<task text — may be sensitive>",
  "name": "fmt-mcp-memory",
  "spawnDepth": 0,
  "model": "claude-opus-4-8",
  "taskKind": "in_process_teammate",
  "teamName": "session-87b2bda6",
  "color": "purple",
  "planModeRequired": false,
  "permissionMode": "bypassPermissions"
}
```

This is the **cleanest agent-analytics source in the whole system**: agent type, model, spawn
depth, and permission mode, per invocation, without parsing a single conversation turn. See §5.

### `tool-results/` — overflowed tool output

`toolu_<tool_use_id>.txt` files hold tool output too large to inline. **These contain arbitrary
tool output — file contents, command output, fetched web pages.** Highly sensitive. ccstack should
not read them, and must never index or export them.

---

## 2. Session `.jsonl` record schema

Newline-delimited JSON, one record per line, append-only. **17 record types observed** across
82,569 sampled records.

| `type` | Count | Purpose |
|--------|-------:|---------|
| `assistant` | 30,209 | one assistant API response |
| `user` | 17,920 | user turn **or** tool result |
| `attachment` | 4,869 | injected context (files, system reminders) |
| `queue-operation` | 4,328 | prompt-queue mutation |
| `last-prompt` | 4,292 | pointer to the last prompt (`leafUuid`) |
| `mode` | 4,206 | mode change |
| `permission-mode` | 4,174 | permission-mode change |
| `ai-title` | 4,049 | generated session title |
| `system` | 2,285 | hooks, compaction, errors, diagnostics |
| `file-history-snapshot` | 1,739 | file state snapshot for undo |
| `pr-link` | 1,459 | PR created during the session |
| `relocated` | 1,438 | cwd moved |
| `worktree-state` | 1,437 | worktree association |
| `file-history-delta` | 80 | incremental file change |
| `bridge-session` | 55 | remote-control/bridge linkage |
| `frame-link` | 25 | browser frame reference |
| `agent-name` | 4 | agent naming |

### Common conversational envelope

Present on 100% of `user`, `assistant`, `attachment`, and `system` records:

| Field | Type | Notes |
|-------|------|-------|
| `uuid` | string | this record's identity |
| `parentUuid` | string \| null | **the linked-list backbone** — parent record |
| `sessionId` | string | equals the filename stem |
| `timestamp` | ISO-8601 string | |
| `cwd` | string | git root (see §1) |
| `gitBranch` | string | branch at record time |
| `version` | string | **CLI version that wrote the record** |
| `isSidechain` | bool | true ⇒ subagent turn |
| `userType`, `entrypoint` | string | |
| `slug` | string | ~38% — session slug |
| `session_id` | string | ~60% — snake_case duplicate of `sessionId`; both appear. Read `sessionId`, tolerate both |

`version` on every record is a gift: a transcript is self-describing about which CLI version
produced each line, which is how ccstack can safely handle schema drift across the 2.1.x range
(records here span 2.1.198 → 2.1.215).

### `assistant`

`message` is the raw Anthropic API response object:
`{id, type, role, model, content, stop_reason, stop_sequence, stop_details, usage, diagnostics}`.

`message.usage`:
`{input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens,
service_tier, cache_creation, inference_geo, server_tool_use, iterations, speed}`.

**Attribution fields — the analytics payload** (top-level on the record, not inside `message`):

| Field | Frequency | Example value |
|-------|----------:|---------------|
| `attributionSkill` | 1,878 | `compound-engineering:ce-frontend-design` |
| `attributionMcpServer` | 1,297 | `computer-use` |
| `attributionMcpTool` | 1,297 | `request_access` |
| `attributionPlugin` | 1,262 | `compound-engineering` |

These are exactly the "usage per skill / per plugin / per MCP tool" dimensions the spec wants, and
they are **already attributed by the CLI** — no heuristic parsing of tool-call names needed. Note
skill names carry the `plugin:skill` namespace, so plugin-provided and personal skills are
distinguishable. Also present: `requestId` (99%), `effort` (2%), `isApiErrorMessage` / `error` /
`apiErrorStatus` (rare), `supersedesUuids` (rare).

### `user`

Either a real user turn or a tool result. Discriminator: `toolUseResult` is present on **85%** of
`user` records — those are tool results, not human input. Also `sourceToolAssistantUUID` (85%,
links back to the assistant record that issued the call), `promptId` (99%), `permissionMode` (9%),
`promptSource` (9%), `isMeta` (2%), `isCompactSummary` (rare).

`toolUseResult` is a **union typed by which tool ran** — no discriminator field, you infer from
key presence:

| Keys | Tool |
|------|------|
| `stdout`, `stderr`, `interrupted`, `isImage`, `noOutputExpected` | Bash |
| `filePath`, `originalFile`, `structuredPatch`, `userModified` | Write/Edit |
| `oldString`, `newString`, `replaceAll` | Edit |
| `file` | Read |
| `agentId`, `prompt`, `description`, `resolvedModel`, `isAsync`, `outputFile` | Agent |
| `taskId`, `updatedFields` | Task* |

`resolvedModel` on Agent results gives per-subagent model attribution from the parent transcript.

### `system`

`subtype` discriminates. Hook-related fields on ~35%: `hookCount`, `hookInfos`, `hookErrors`,
`preventedContinuation`, `stopReason`, `hasOutput`, `toolUseID`, `hookAdditionalContext`. Also
`durationMs` / `messageCount` (48%, compaction), `compactMetadata`, `level`,
`originalModel`/`fallbackModel` (model fallback events), `apiRefusalCategory`.

**Hook analytics are viable from here**: `hookInfos` + `hookErrors` + `preventedContinuation` give
which hooks fired, whether they errored, and whether they blocked. That is a genuinely useful
"is my hook actually working?" panel, and it is otherwise invisible.

### Reconstructing a session

Records form a **tree, not a list**: follow `parentUuid` from each leaf. Branches exist (retries,
edits, `supersedesUuids`). To render the active thread, start from the `leafUuid` in the
`last-prompt` record and walk `parentUuid` backwards. Filter `isSidechain: true` to separate
subagent turns from the main thread. Records are append-only, so a session file may be being
written while ccstack reads it — read tolerantly and **skip unparseable trailing lines** (a
partial last line is normal, not corruption).

---

## 3. Token and cost data

**Token counts: yes. Cost: no.**

- Per-response token usage is in `message.usage` on every `assistant` record (§2). Complete and
  precise: input, output, cache-creation, cache-read.
- **No cost field exists anywhere in the transcripts.** Verified by scanning every assistant
  record key for `cost` — zero hits. Cost must be computed from tokens × per-model pricing, which
  ccstack would have to carry and maintain itself. `message.model` is present on every record, so
  the join is possible; the pricing table is the liability.
- **Per-project cost rollups DO exist**, in `~/.claude.json` → `projects[path]`: `lastCost`,
  `lastTotalInputTokens`, `lastTotalOutputTokens`, `lastTotalCacheCreationInputTokens`,
  `lastTotalCacheReadInputTokens`, `lastAPIDuration`, `lastDuration`, `lastLinesAdded`,
  `lastLinesRemoved`, `lastModelUsage`, `lastSessionId`, `lastTotalWebSearchRequests`. Present on
  56 of 58 project entries.
  **But these are "last session only", not cumulative** — the `last` prefix is literal. They
  answer "what did the most recent session in this project cost", not "what has this project
  cost". Do not present them as totals.
- `~/.claude/stats-cache.json` (19,938 bytes, mtime 2026-06-12) exists and is stale by five weeks
  — an abandoned or infrequently-refreshed cache. Not inspected in depth; do not depend on it.

---

## 4. Other runtime directories

Structural map. **Every path in this table is runtime state, not config.**

| Path | Shape | Contents |
|------|-------|----------|
| `~/.claude/history.jsonl` | JSONL, **10,750 records, 3.2 MB** | `{display, pastedContents, project, sessionId, timestamp}`. `display` is **verbatim user prompt text**; `pastedContents` holds pasted material. Extremely sensitive |
| `~/.claude/sessions/` | `<pid>.json` | live-session registry keyed by process ID |
| `~/.claude/tasks/` | **1,635 dirs** | `<uuid>/` and `session-<short>/`, each with `.lock` and numbered `1.json`, `2.json`, … — background-task state |
| `~/.claude/session-env/` | **978 entries** | per-session environment capture |
| `~/.claude/file-history/` | **139 dirs** | per-session file backups for undo; also content-addressed `<hash>@v2` entries. Contains **full copies of user source files** |
| `~/.claude/shell-snapshots/` | `snapshot-zsh-<epoch>-<rand>.sh` | captured shell environment; may contain env vars, i.e. **secrets** |
| `~/.claude/paste-cache/` | 62 entries | cached pasted content |
| `~/.claude/debug/`, `daemon/`, `jobs/`, `telemetry/`, `cache/`, `backups/`, `ide/`, `teams/`, `plans/` | mixed | assorted runtime state |
| `~/.claude/mcp-needs-auth-cache.json` | JSON map | see `mcp.md` §1 |
| `~/.claude/stats-cache.json` | JSON | stale usage cache (§3) |

### Paths ccstack must NEVER write

Per the spec's "config files only" rule, **ccstack writes configuration and nothing else.** The
following are off-limits for writes, unconditionally:

```
~/.claude/projects/**            (transcripts, tool-results, subagents)
~/.claude/history.jsonl
~/.claude/sessions/
~/.claude/tasks/
~/.claude/session-env/
~/.claude/file-history/
~/.claude/shell-snapshots/
~/.claude/paste-cache/
~/.claude/daemon/ ~/.claude/jobs/ ~/.claude/debug/ ~/.claude/telemetry/
~/.claude/cache/ ~/.claude/stats-cache.json ~/.claude/mcp-needs-auth-cache.json
~/.claude.json                   (see mcp.md §6 — read-only for a different reason)
```

Two of these are actively written by the running CLI (`history.jsonl`, `sessions/`, the current
session's `.jsonl`), so a write is not merely out of scope — it is a data race against a live
process.

`~/.claude/projects/<enc>/memory/` is the **one exception**: it lives under a runtime directory
but is user-editable config (see `memory.md` §8), and even there writes must be confined to
explicit user action.

### Read-side privacy rules

`history.jsonl`, `tool-results/`, `file-history/`, `paste-cache/`, `shell-snapshots/`, and the
message bodies inside session `.jsonl` files all contain **user content and potentially secrets**.
ccstack's analytics must read only **metadata** — record types, timestamps, token counts,
attribution fields, tool names — and must never persist message content into its SQLite cache,
never render it outside an explicit user-initiated transcript viewer, and never include it in any
export, log, or error report. The derived index is rebuildable, so there is no reason for content
to be in it.

---

## 5. What analytics is actually feasible

### Feasible and cheap — `~/.claude.json` counters

Read three keys, get most of the value, zero transcript parsing:

| Key | Shape | Live scale here |
|-----|-------|-----------------|
| `skillUsage` | `{name: {usageCount, lastUsedAt}}` | **117 skills** |
| `pluginUsage` | `{name@source: {usageCount, lastUsedAt, lastUsedNumStartups}}` | **29 plugins** |
| `agentLastUsed` | `{name: <epoch ms>}` | **1 agent** |

Real examples: `"superpowers:brainstorming": {"usageCount": 139, "lastUsedAt": 1784523951138}`;
`"cowork-plugin-management@inline": {"usageCount": 0, "lastUsedAt": …, "lastUsedNumStartups": 1047}`.

Skill keys are namespaced `plugin:skill` for plugin skills, bare for personal ones — the same
convention as `attributionSkill`, so the two sources **join cleanly**. Plugin keys carry an
`@source` suffix (`@inline` for built-ins).

Caveats: these are **lifetime counters with no time dimension** — you get a total and a last-used
timestamp, never a trend. `pluginUsage.usageCount` is `0` for many plugins that clearly *are*
loaded, so it appears to count explicit invocations, not loads; treat `lastUsedAt` as the more
reliable signal. `agentLastUsed` has **one entry** despite heavy subagent use in these transcripts,
so it is either near-useless or tracks something narrower than "agent ran" — do not build the
agent view on it.

**This is the right source for the "unused config" feature**: a skill on disk with no `skillUsage`
entry, or a `lastUsedAt` months old, is a deletion candidate. That is high-value and costs one
file read.

### Feasible with work — transcript mining

- **Per-skill / per-plugin / per-MCP-tool usage over time.** The `attribution*` fields (§2) give
  pre-attributed dimensions with a timestamp on every record. This is the real analytics
  foundation: unlike the `~/.claude.json` counters, it is time-series and per-project.
- **Token consumption** by project, session, model, and day, from `message.usage`.
- **Cache-hit efficiency** — `cache_read_input_tokens` vs `input_tokens` — a genuinely
  interesting, otherwise-invisible metric.
- **Subagent usage**: agent type, model, spawn depth, permission mode, from
  `subagents/*.meta.json` (§1). Cheap and clean.
- **Hook firing and failure rates**, from `system` records' `hookInfos` / `hookErrors` /
  `preventedContinuation` (§2).
- **Config-drift correlation**: `version` on every record lets you say "this stopped working at
  2.1.207".
- **Tool-use frequency** from `toolUseResult` key-shape inference (§2).

### NOT feasible

- **Cost, without a maintained pricing table.** No cost field exists (§3). Any cost figure ccstack
  shows is its own estimate and must be labeled as such.
- **Cumulative per-project cost from `~/.claude.json`.** The `last*` fields are last-session-only
  (§3). Presenting them as totals would be wrong.
- **Reliable per-agent invocation counts from `agentLastUsed`** — one entry for the whole machine.
  Count `subagents/*.meta.json` files instead.
- **Whether a config item is *effective*.** Transcripts record what ran, never what was *loaded
  but unused*. A skill that loaded into context and was never chosen is indistinguishable from one
  that never loaded. Only `/context` shows loaded-state, and it is not persisted.
- **Historical config state.** Nothing versions the config files. "When did I add this MCP server"
  is unanswerable from `~/.claude/` — which is exactly the gap ccstack's git-backed truth repo
  fills, going forward only.
- **Cross-machine anything.** Auto memory and all runtime state are explicitly machine-local.
- **Attribution before it existed.** `attribution*` fields are recent; older transcripts lack
  them. Gate any attribution query on the record's `version` field rather than assuming coverage.

### Cost of the transcript approach

410 files here, the largest sampled at 328 KB, ~82K records across a 120-file sample. A full scan
is seconds, not minutes — but it grows without bound and is never pruned. ccstack should
incrementally index by `(file, mtime, byte-offset)` into its SQLite cache, storing **metadata
only** (§4), and treat the index as fully rebuildable, per the spec's "SQLite is a cache, never
truth" rule.

---

## 6. Doc-vs-reality and stability warnings

1. **None of this is documented.** No official page describes the transcript format, the path
   encoding, the sidecar directories, or the attribution fields. Everything here is
   reverse-engineered. It can change in any patch release, silently.

2. **The path encoding is lossy and worktree-inconsistent** (§1). The single most likely place for
   ccstack to introduce a subtle bug. Group by `cwd`, never by directory name; never decode.

3. **Duplicate `sessionId` / `session_id` fields** coexist in the same records (~60% carry both).
   Cause unknown — possibly a migration in progress. Read `sessionId`, tolerate both.

4. **`agentLastUsed` has one entry** despite heavy observed subagent use. Either it tracks
   something narrower than its name suggests, or it is partially broken. **Unverified.** Do not
   build on it.

5. **`pluginUsage.usageCount` is 0 for plugins that are demonstrably loaded.** Semantics of
   "usage" are unconfirmed. **Unverified.**

6. **`stats-cache.json` is five weeks stale** — abandoned or rarely refreshed. Do not depend on it.

7. **The `toolUseResult` union has no discriminator.** Key-presence inference works today but is
   brittle; a new tool with overlapping keys breaks it. Prefer joining to the originating
   `tool_use` block in the parent assistant record via `sourceToolAssistantUUID` when precision
   matters.

8. **Analytics is deferred per the handover.** This document exists so the directory mapping is not
   lost, not to justify building analytics now. The one thing worth acting on early is the *write
   blocklist* in §4 — that constrains the foundation and must be enforced from the first commit,
   not retrofitted.

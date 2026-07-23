# Monitors

> Persistent plugin shell scripts that stream lines into Claude's context · **inventory +
> ccstack-owned authoring** (plugin-only, no per-monitor toggle) · **new session** (a plugin
> update needs a full restart)

> **This is the least-documented surface in Claude Code.** There is no published page for
> monitors. Every schema claim below comes from the 2.1.215 binary's own zod definition; confidence
> is stated where it is less than High, and the open questions are listed honestly in the
> constraints. **No monitor exists anywhere on this machine** — everything here is static analysis.

## What it is

A monitor is a **long-running shell command whose every stdout line is injected into the model's
context as a `<task_notification>` event**. The process runs for the lifetime of the session. From
the binary's own field description: *"Shell command to run as a persistent background monitor. Each
stdout line is delivered to the model as a `<task_notification>` event; the process runs for the
session lifetime."*

The container schema adds the whole security story in one sentence: *"Background watch scripts the
host arms as persistent Monitor tasks (**unsandboxed, same trust tier as hooks**) so plugins need
not instruct the model to arm them."* A monitor is the **declarative form** of something a plugin
would otherwise ask Claude to do with the `Monitor` tool.

### Monitor vs hook — the distinction that matters

Both are plugin-declared, unsandboxed, hook-trust-tier shell execution. The difference is direction
and duration:

| | **Hook** | **Monitor** |
|---|---|---|
| Trigger | An **event** in the session (one of 30) | Armed **once**; then the *external world* drives it |
| Lifetime | Per-invocation; runs and exits | **Whole session**, persistent process |
| Direction | Claude Code → process → decision returned | Process → Claude Code → context injection |
| Can block / veto | **Yes** — exit codes / JSON gate the tool call | **No** — a monitor cannot deny or modify anything |
| Config location | `hooks/hooks.json` or any settings file | `monitors/monitors.json` — **plugins only** |
| Dedup key | `command`+`args`+`if` | **`name`, within a plugin** |

The load-bearing consequence: **a monitor is an input channel, not a control point.** It cannot
block a tool call — but it *can* inject arbitrary, attacker-influenceable text into the model's
context on a schedule it chooses.

## Where it lives

**Plugins only.** There is no settings.json key, no `~/.claude/monitors/`, and no project
`.claude/monitors/`. Resolution order from the loader:

| Precedence | Source | Notes |
|---|---|---|
| 1 | `manifest.experimental.monitors` | Preferred key |
| 2 | `manifest.monitors` | Top-level fallback |
| 3 | `<plugin>/monitors/monitors.json` | Convention default — **only when both keys are absent** |

The value is a union: a **string path** relative to plugin root, or the **inline array**. Path
traversal (`..`, absolute) resolves to `null` — same guard as LSP.

Two behaviours worth knowing:

- **A manifest key shadows the folder, silently.** If a key is set *and* `monitors/monitors.json`
  exists, Claude Code emits a `folder-shadowed-by-manifest` diagnostic and ignores the file — but
  surfaces it in no listing ccstack can read, so **ccstack must emit that shadow diagnostic itself.**
- **`experimental.monitors` is instrumented as a dead-probe** (`tengu_dead_probe_plugin_toplevel_experimental`)
  measuring which spelling authors use — a strong signal the `experimental` prefix is on its way
  out. **Version-gate any writer.**

## Configuration

`S.strictObject` — **unknown keys are a hard validation error.** All four fields, confidence High:

| Field | Type | Required | Default | Semantics |
|---|---|---|---|---|
| `name` | string, min 1 | **yes** | — | Identifier, **unique within the plugin**. The dedup key, so re-arming (plugin reload, repeat skill invoke) does not spawn duplicates |
| `command` | string, min 1 | **yes** | — | The persistent shell command. Each stdout line → `<task_notification>`. A **shell string**, not argv |
| `description` | string, min 1 | **yes** | — | Shown in the task panel and notification summary. Required — a monitor cannot be authored without one |
| `when` | `"always"` \| `"on-skill-invoke:<skill>"` | no | `"always"` | Arm trigger (below). The validator requires length > 16, i.e. a non-empty skill name after the `on-skill-invoke:` prefix |

The array wrapper refines: `Monitor names must be unique within a plugin`. Uniqueness is **per
plugin**, not global — two plugins may both ship a monitor named `watch`, so the internal dedup
identity includes the plugin.

### The file is a bare JSON array

Not an object with a `monitors` key. Minimal valid example (**constructed from the schema — no
real example exists locally**):

```json
[
  {
    "name": "ci-watch",
    "command": "cd \"${CLAUDE_PLUGIN_ROOT}\" && ./bin/watch-ci.sh",
    "description": "Reports CI status changes for the current branch",
    "when": "always"
  }
]
```

### Placeholders, cwd, and arming

Substituted in `command`: `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`, `${CLAUDE_PROJECT_DIR}`,
`${user_config.*}`, and `${ENV_VAR}`. **Monitors run in the session cwd, not the plugin root** — the
schema tells authors to `cd "${CLAUDE_PLUGIN_ROOT}" &&` first, so a bare relative `./bin/foo.sh`
breaks. Lint for it.

| `when` | Arms |
|---|---|
| `"always"` (default) | At **session start**, and again on **plugin reload** |
| `"on-skill-invoke:<skill>"` | The **first time** that skill is dispatched (Skill tool or slash command), once per session — the deferred-arming pattern, costs nothing until the skill is used |

## How the data is structured and exposed

### On-disk shape

`<plugin>/monitors/monitors.json` (or the manifest key), a bare array of the objects above. **No
example exists on this machine** — zero of the 5 cached marketplaces and 58 `plugin.json` files
ship a `monitors/` directory or a `monitors` manifest key (`find` across `~/.claude/plugins/`
returns nothing). The example above is schema-derived, not observed.

### How ccstack's type model represents it

`app/server/src/core/surface.ts` defines `SurfaceKind` **`"monitor"`**, pinned to
`SURFACE_TIER["monitor"] = "EditableConfig"`. As with LSP, read this against reality: the *kind* is
EditableConfig (a `monitors.json` a ccstack-authored plugin could write), but there is **no toggle
granularity and no user/project scope** — so the surface is presented **read-only in v1**. A
proposed read model (not built — no `core/monitors.ts`):

```ts
interface MonitorView {
  surface: Surface;                 // kind "monitor"
  pluginId: string;
  name: string;                     // unique within the plugin
  command: string;                  // shell string — a code-execution + injection surface
  description: string;
  when: "always" | `on-skill-invoke:${string}`;
  shadowedByManifest: boolean;      // monitors/monitors.json present but a manifest key wins
  bareRelativeCommand: boolean;     // lint: runs in session cwd, not plugin root
}
```

### Relationship to the `Monitor` tool

Plugin monitors and the model-facing `Monitor` tool are **the same runtime mechanism, reached two
ways**: the host arms plugin monitors declaratively from `monitors.json`; the model arms `Monitor`
tasks at its own discretion mid-session. For ccstack the line is clean — **plugin monitors are
configuration (scannable on disk) and belong in the inventory; model-armed `Monitor` tasks are
session runtime and belong nowhere near the truth repo.** Both surface in the agents/tasks panel
under a `Monitors` header.

### HTTP surface

`GET /api/monitors` returns the scoped, validated inventory. The shared
`POST /api/connections/custom/{preview,apply}` flow creates or updates a reviewed ccstack-owned
monitor plugin; it never edits a third-party installation cache.

## How ccstack handles it

- **Tier:** the type model marks `monitor` EditableConfig, but the surface is presented as a
  **read-only inventory + risk badge** — no per-monitor override exists.
- **Effect timing:** **new session**, with sharp edges. Editing `monitors.json` takes the next
  session (no watcher). Enabling a plugin arms `always` monitors next session or on reload.
  **Disabling a plugin does *not* stop its running monitors — they persist to session end.** A
  plugin update mid-session requires a **full session restart** — `/reload-plugins` is enough for
  hooks/MCP/LSP but **not** monitors. `on-skill-invoke` monitors arm *within* the session on first
  dispatch.
- **Toggle:** **none per monitor.** The only lever is disabling the **whole plugin** via
  `enabledPlugins` — and even that leaves running monitors alive until session end.
- **Reads:** check manifest keys **before** the folder, emit the shadow diagnostic, resolve string
  paths against plugin root (reject traversal), validate strictly, and preserve unknown keys
  byte-faithfully despite strict validation.
- **Writes:** none, except inside a ccstack-authored plugin.

## Honest constraints

- **Monitors are the highest-trust surface a plugin can declare, and the least visible.** Unsandboxed
  hook-tier execution, **no approval prompt** (the plugin-level trust decision is the only gate,
  confidence Medium-High), and a persistent injection channel. **ccstack must treat "this plugin
  declares monitors" as a first-class risk badge, at least as loud as "declares hooks"** — a monitor
  is one line in a JSON file no CLI surface lists.
- **It survives the plugin being disabled** — a genuinely surprising property for a security
  control, and a mandatory effect-status caveat.
- **Project-scope `@skills-dir` plugins do not load monitors at all** (personal-scope ones do) — an
  identical plugin directory behaves differently by location. High-value drift to surface.
- **Open questions I could not determine** (no docs, could not run one):
  1. **Whether monitor output is wrapped in an untrusted-data envelope.** Channels wrap inbound
     content; for monitors I found only `<task_notification>` with no comparable labelling. If
     unwrapped, monitors are a *softer* injection path than channels. Confidence it is unwrapped:
     Medium. This is the single most important open question.
  2. **stderr handling** — dropped, logged, or also injected: unknown.
  3. **Rate limiting / backpressure** — no throttle or line cap found; context-exhaustion is an
     obvious failure mode.
  4. **Restart-on-crash** — monitors have no `restartOnCrash`/`maxRestarts` (unlike LSP); crash
     behaviour unknown.
  5. **Per-monitor disable** — no override analogous to `skillOverrides` found. Confidence none
     exists: Medium-High.
- **`${user_config.*}` in a monitor command** may interpolate a Keychain secret into a shell line,
  visible in the process table. (The format doc corrected an earlier claim that `${user_config.*}`
  was unsupported — the 2.1.215 schema lists it; runtime substitution is Medium confidence.)

## Build status

**Built.** `core/monitors.ts` scans manifest and file declarations, validates the strict schema,
reports shadowed folders and session-relative commands, and keeps Global versus Project/Local
installations separate. `/api/monitors` exposes that inventory without starting any process.

The Monitors screen supports search, detail inspection, source/plugin provenance, whole-plugin
enable/disable, and reviewed authoring or editing of a focused ccstack-owned monitor plugin.
Third-party installation caches stay read-only and route to Plugins for update or uninstall.
There is deliberately no per-monitor toggle: Claude exposes none, and the UI states that a
running monitor survives plugin disablement until its current session ends.

## Source

`docs/formats/monitors.md` (§1 what it is + hook comparison, §2 resolution/shadowing, §3 schema, §4
placeholders/arming/lifecycle, §5 the `Monitor`-tool relationship, §6 security, §8 open questions).
`app/server/src/core/surface.ts` (`"monitor"` → EditableConfig). No decisions specific to monitors;
D7 (drift → Audit) applies to the shadow check.

# Format reference — Monitors

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: the 2.1.215 Mach-O binary (`strings -a`; 38 `monitor` references, of which 4
> name `monitors.json` and 2 name `monitors/monitors.json`) + the live corpus.
> **Everything read-only.**
>
> **This is the least-documented surface in Claude Code.** There is no published page for
> monitors — not in plugins-reference, not anywhere in the docs map. Every schema claim
> below comes from the binary's own zod definition, quoted verbatim so it can be
> re-checked. Where I could not determine behaviour, §8 says so rather than guessing.
>
> Deepens `docs/formats/plugins.md` §3.7.

---

## 1. What a monitor IS

A monitor is a **long-running shell command whose every stdout line is injected into the
model's context as a `<task_notification>` event**. The process runs for the lifetime of
the session.

That is a genuinely different primitive from a hook, and the distinction matters enough
to state precisely. From the binary's own field description:

> *"Shell command to run as a persistent background monitor. Each stdout line is
> delivered to the model as a `<task_notification>` event; the process runs for the
> session lifetime."*

And from the container schema:

> *"Background watch scripts the host arms as persistent Monitor tasks (unsandboxed, same
> trust tier as hooks) so plugins need not instruct the model to arm them. When omitted,
> `monitors/monitors.json` at the plugin root is loaded if present."*

Two phrases there carry the whole security and design story: **"unsandboxed, same trust
tier as hooks"**, and **"so plugins need not instruct the model to arm them"** — a
monitor is the declarative form of something a plugin would otherwise have to ask Claude
to do with the `Monitor` tool.

### 1.1 Monitors vs hooks — the comparison that actually distinguishes them

Both are plugin-declared, both are unsandboxed shell execution at the same trust tier.
The difference is the direction and duration of control.

| | **Hook** | **Monitor** |
|---|---|---|
| Trigger | An **event** in the session (one of 30, `hooks.md`) | Armed **once**; then the *external world* drives it |
| Lifetime | Per-invocation; runs and exits | **Whole session**, persistent process |
| Direction | Claude Code → process → decision returned | Process → Claude Code → context injection |
| Can block / veto | **Yes** — exit codes and JSON control flow gate the tool call | **No.** A monitor cannot deny or modify anything |
| Output destination | Structured control response, consumed by the harness | **Every stdout line** becomes a `<task_notification>` the model reads |
| Config location | `hooks/hooks.json` or any settings file | `monitors/monitors.json` — **plugins only** |
| Cross-scope merge | Union across user/project/local (`merge-semantics-tests.md`) | N/A — no settings-file form exists |
| Dedup key | `command` + `args` + `if` | **`name`, within a plugin** |

The load-bearing consequence: **a monitor is an input channel, not a control point.** A
malicious or compromised monitor cannot block a tool call — but it *can* inject arbitrary
attacker-controlled text straight into the model's context on a schedule it chooses. See
§6.

Confidence: **High** on every row (schema text and hook docs both read directly), except
"cannot block", which is **Medium-High** — no control-flow return path exists for
monitors in any string I found, but I could not run one to prove it.

## 2. Where monitors are declared

Plugins only. There is **no** settings.json key, no `~/.claude/monitors/`, and no project
`.claude/monitors/`. Verified by exhaustive search: `monitors` appears in the settings
key list nowhere, and the loader (`Lg_`) takes a plugin root as its first argument.

Resolution order, from the loader:

```js
ayo(t.experimental?.monitors, t.monitors, "monitors")
let o = t.experimental?.monitors ?? t.monitors, i
if (o === void 0) {
  let s = Rs.join(e, "monitors", "monitors.json")
  if (await Eg(s)) i = s
} else if (typeof o === "string") { let s = NOt(e, o) … }
```

| Precedence | Source | Notes |
|---|---|---|
| 1 | `manifest.experimental.monitors` | Preferred key |
| 2 | `manifest.monitors` | Top-level fallback |
| 3 | `<plugin>/monitors/monitors.json` | Convention default, only when both keys are absent |

The value is a union: a **string path** relative to plugin root, or the **inline array**.

Two behaviours worth knowing:

- **A manifest key shadows the folder, and Claude Code says so.** If either key is set
  *and* `monitors/monitors.json` exists, a `folder-shadowed-by-manifest` diagnostic is
  emitted naming the winning manifest field. The file on disk is silently unused —
  exactly the kind of invisible drift ccstack exists to surface.
- **`experimental.monitors` is instrumented as a dead-probe.** The
  `tengu_dead_probe_plugin_toplevel_experimental` telemetry event fires to measure which
  spelling authors use. That is a strong signal the `experimental` prefix is on its way
  out — **version-gate any writer**.

Path traversal is blocked by the same `NOt` resolver used for LSP: a path escaping the
plugin root resolves to `null`.

## 3. Schema (`oKm`)

`S.strictObject` — **unknown keys are a hard validation error.** All four fields verbatim
from the binary. Confidence: **High**.

| Field | Type | Required | Default | Meaning |
|---|---|---|---|---|
| `name` | string, min 1 | **yes** | — | Identifier, unique within the plugin. **Used to dedupe** so re-arming (plugin reload, repeat skill invoke) does not spawn duplicates |
| `command` | string, min 1 | **yes** | — | The persistent shell command. Each stdout line → `<task_notification>` |
| `description` | string, min 1 | **yes** | — | Shown in the task panel and notification summary |
| `when` | `"always"` \| `"on-skill-invoke:<skill>"` | no | `"always"` | Arm trigger — §4.2 |

The array wrapper (`iSi`) adds one refinement:

```js
S.array(oKm()).refine(
  e => new Set(e.map(t => t.name)).size === e.length,
  { message: "Monitor names must be unique within a plugin" }
)
```

Uniqueness is scoped **per plugin**, not globally — two plugins may both ship a monitor
named `watch`. The internal dedup identity therefore includes the plugin.

`description` being **required** (min 1) is worth noting: unlike most optional-metadata
fields, a monitor cannot be authored without a human-readable summary, because it surfaces
in the task panel.

### 3.1 Minimal valid example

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

Note the file is a **bare JSON array**, not an object with a `monitors` key.

> **No example exists on this machine.** Zero of the 5 cached marketplaces and 58
> `plugin.json` files ship a `monitors/` directory or a `monitors` manifest key —
> confirmed by `find` across `~/.claude/plugins/`. The example above is constructed from
> the schema, not observed. This matches `plugins.md`'s note that no plugin here ships
> `hooks/hooks.json` either.

## 4. Execution semantics

### 4.1 Placeholders and cwd

From the `command` description, verbatim:

> *"`${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`, `${CLAUDE_PROJECT_DIR}`,
> `${user_config.*}`, and `${ENV_VAR}` are substituted. Runs in the session cwd — prefix
> with `cd "${CLAUDE_PLUGIN_ROOT}" && ` if the script needs its own directory."*

**Monitors run in the session cwd, not the plugin root.** The schema goes out of its way
to tell authors to `cd` first — a plugin-relative `./bin/foo.sh` breaks. ccstack should
lint for a bare relative command.

> **This corrects `plugins.md` §3.7**, which states monitor commands support the three
> `CLAUDE_*` placeholders and any `${ENV_VAR}` **"but not `${user_config.*}`"**. The
> 2.1.215 schema lists `${user_config.*}` explicitly. Either the behaviour changed or the
> earlier reading was wrong. Confidence: **High** that the schema documents it (quoted
> above); **Medium** that substitution actually occurs at runtime, since I could not run
> a monitor. Treat `${user_config.*}` in a monitor as *probably supported, verify before
> relying on it* — and note the security angle in §6.

### 4.2 Arming

| `when` | Arms |
|---|---|
| `"always"` (default) | At **session start**, and again on **plugin reload** |
| `"on-skill-invoke:<skill>"` | The **first time** that skill is dispatched, via the `Skill` tool or a slash command |

The validator requires length > 16, i.e. a non-empty skill name after the 16-character
prefix `on-skill-invoke:`.

`on-skill-invoke` is the interesting mode: a plugin can ship a monitor that costs nothing
until its skill is actually used — the deferred-arming pattern. "First time" means once
per session; re-invoking the skill does not spawn a second process, which is precisely
what `name`-based dedup exists to guarantee.

### 4.3 Lifecycle and the two known gotchas

Both come from `plugins.md` (§3.7, §4, §7.7) and are corroborated by the schema's
"session lifetime" language:

1. **Disabling a plugin mid-session does not stop its running monitors.** They stop only
   at session end. Any ccstack "effect status" chip on a plugin toggle must say so.
2. **A plugin update mid-session requires a full session restart for monitors** —
   `/reload-plugins` is enough for hooks, MCP, and LSP, but not monitors. Until restart,
   the monitor is still running the *old* version's script from a
   `${CLAUDE_PLUGIN_ROOT}` that will be reaped in ~7 days.

Additionally, from `plugins.md` §1.1: **project-scope `@skills-dir` plugins do not load
monitors at all**, while personal-scope ones do. So an identical plugin directory behaves
differently based on where it sits — high-value drift for ccstack to surface.

### 4.4 Where monitors are not available

Monitors run only in **interactive CLI sessions** and are skipped where the `Monitor`
tool is unavailable. They surface in the agents/tasks panel under a **`Monitors`** header
(alongside `Shells`, `MCP tasks`, `Cloud agents`), confirming they are modelled as
first-class background tasks.

Per `scheduled-tasks.md` §3, **background Bash and monitor tasks are never restored on
`--resume`** — a resumed session re-arms `always` monitors fresh but does not inherit the
old processes.

## 5. Relationship to the `Monitor` tool

The schema phrase *"the host arms as persistent Monitor tasks … so plugins need not
instruct the model to arm them"* establishes the relationship directly: **plugin monitors
and the model-facing `Monitor` tool are the same runtime mechanism, reached two ways.**

| | Plugin monitor | `Monitor` tool |
|---|---|---|
| Armed by | The host, declaratively, from `monitors.json` | The **model**, at its discretion, mid-session |
| Survives model choice | Yes — always armed per `when` | No — the model must decide to call it |
| ccstack visibility | **Config; scannable on disk** | **Runtime; not config at all** |

The official docs reference the `Monitor` tool from the `/loop` page — noting Claude may
use it directly for self-paced loops because "Monitor runs a background script and
streams each output line back, which avoids polling altogether."

**For ccstack this is a clean line:** plugin monitors are configuration and belong in the
inventory. Model-armed `Monitor` tasks are session runtime and belong nowhere near the
truth repo.

## 6. Security

Monitors are, on the evidence, **the highest-trust surface a plugin can declare** — and
the least visible.

- **Unsandboxed, hook trust tier**, stated in the schema itself. Installing a plugin
  grants arbitrary persistent code execution for every session.
- **No approval prompt.** Unlike MCP servers (per-server consent) and project trust
  dialogs, I found no monitor-specific consent gate. The plugin-level trust decision is
  the only gate. Confidence: **Medium-High** — absence of evidence, but I searched
  specifically and found no monitor consent string.
- **A persistent injection channel.** Every stdout line lands in the model's context as a
  `<task_notification>`. A monitor tailing a log, a webhook, or a chat feed pipes
  attacker-influenceable text to the model continuously. Unlike a channel event
  (`channels.md` §6), I found **no** evidence monitor output is wrapped in an
  untrusted-data envelope — it appears to arrive as a plain notification. Confidence that
  it is *not* wrapped: **Medium**. This is the single most important open question on
  this surface and §8 flags it.
- **`${user_config.*}` in monitor commands** (§4.1) means a monitor may interpolate
  secrets from Keychain into a shell command line — visible in the process table.
- **`command` is a shell string**, not argv, so it is shell-interpreted with all that
  implies.
- **It survives the plugin being disabled** (§4.3), which is a genuinely surprising
  property for a security control.

> **ccstack must treat "this plugin declares monitors" as a first-class risk badge**, at
> least as loud as "declares hooks". A user auditing a plugin sees skills and commands
> easily; a monitor is one line in a JSON file no CLI surface lists.

## 7. Doc vs reality

| # | Claim | Source | Reality on 2.1.215 | Impact |
|---|---|---|---|---|
| 1 | Monitors are documented | — | **No published documentation page exists.** Not in plugins-reference, not in the docs map. The binary's zod `.describe()` strings are the *only* specification | **High** — nothing to cross-check; this doc is the reference |
| 2 | `${user_config.*}` unsupported in monitor commands | `plugins.md` §3.7 | Schema lists it **explicitly** as substituted | Medium — and it is a secrets-handling question |
| 3 | Monitors live at `monitors/monitors.json` | `plugins.md` §3.2 | True only as **fallback**; two manifest keys take precedence and silently shadow the folder | Medium — scanner must check manifest first |
| 4 | `experimental.monitors` is the stable spelling | `plugins.md` §2 | Both work; the pair is instrumented by a **dead-probe telemetry event** measuring which is used | Medium — expect migration; version-gate writers |
| 5 | Disabling a plugin stops its components | reasonable expectation | **Monitors keep running to session end** | High for the effect-status UI |

## 8. What I could not determine

Stated plainly, because this surface has no docs to fall back on:

1. **Whether monitor output is wrapped in an untrusted-data envelope.** Channels wrap
   inbound content in `<channel>`; routine fire text gets an explicit
   `<routine-fire-payload>` block *"labelled as untrusted data"*. For monitors I found
   only `<task_notification>` with no comparable labelling language. **If it is unwrapped,
   monitors are a softer injection path than channels** — worth confirming before ccstack
   writes any guidance about monitor safety.
2. **stderr handling.** The schema says *stdout* lines become notifications. What happens
   to stderr — dropped, logged, or also injected — I could not determine.
3. **Rate limiting / backpressure.** A monitor emitting thousands of lines per second has
   an obvious context-exhaustion failure mode. I found no throttle, buffer cap, or line
   limit. Absence of evidence only.
4. **Restart-on-crash behaviour.** LSP servers have explicit `restartOnCrash` /
   `maxRestarts`. Monitors have **no such fields** — whether a crashed monitor is
   respawned, and whether the model is told, is unknown.
5. **Whether monitors can be individually disabled.** I found no per-monitor override
   analogous to `skillOverrides`. The plugin toggle appears to be the only lever.
   Confidence that no per-monitor toggle exists: **Medium-High**.
6. **Live behaviour of any kind.** No plugin on this machine ships monitors, and the
   read-only constraint ruled out installing one. Everything here is static analysis.

## 9. ccstack READ / WRITE guidance

### READ

| Source | Path | Notes |
|---|---|---|
| Manifest key (preferred) | `<plugin>/.claude-plugin/plugin.json` → `experimental.monitors` | String path or inline array |
| Manifest key (fallback) | same → `monitors` | Top-level spelling |
| Convention default | `<plugin>/monitors/monitors.json` | **Only** when both keys absent |
| Catalog cache | `~/.claude/plugins/plugin-catalog-cache.json` → `components` | Cheap per-plugin component inventory; verify against the manifest |

Scanner requirements, in order:

1. **Check manifest keys before the folder.** A folder-only scanner reports monitors that
   are shadowed and never run.
2. **Emit the shadow diagnostic yourself.** Manifest key set *and* `monitors/monitors.json`
   present → report it. Claude Code detects this internally
   (`folder-shadowed-by-manifest`) but surfaces it in no listing ccstack can read.
3. **Resolve string paths against plugin root and reject traversal**, mirroring `NOt`.
4. **Validate strictly.** `strictObject` means an extra key fails the whole load — so a
   typo'd field silently kills every monitor in the plugin. ccstack catching this is
   real value.
5. **Preserve unknown keys byte-faithfully on any round-trip** (`README.md` §1.8),
   despite strict validation — do not normalize through a typed struct.

### WRITE

| Action | Verdict |
|---|---|
| Toggle a single monitor | **Not possible.** No per-monitor override exists (§8.5) |
| Disable all monitors from a plugin | Only by disabling the **whole plugin** via `enabledPlugins`, in ccstack-owned settings |
| Author/edit monitors | Only in a **ccstack-authored plugin**. Editing a cached marketplace plugin is destroyed on update |
| Stop a running monitor | **Not possible from config.** They run to session end regardless (§4.3) |

**Recommendation: monitors are read-only in ccstack v1.** The surface is undocumented,
carries hook-tier trust, has no toggle granularity, and no example exists locally to test
against. The value ccstack adds is **visibility, not editing**:

- A **risk badge** on any plugin declaring monitors, as loud as the hooks badge (§6).
- The **shadowed-folder** drift check.
- **Honest effect-timing copy** on plugin toggles: *"Monitors from this plugin keep
  running until you start a new session."*
- Flagging **project-scope `@skills-dir` plugins** whose monitors silently never load.

### Effect timing

| Change | Takes effect |
|---|---|
| Editing `monitors.json` | **Next session.** No watcher; contrast settings, which live-reload |
| Enabling a plugin with monitors | Next session (or plugin reload, for `when: "always"`) |
| Disabling a plugin with monitors | **Not until session end** — running monitors persist |
| Plugin update mid-session | **Full session restart required** — `/reload-plugins` is not enough |
| `on-skill-invoke` monitors | Arm **within** the session, on first dispatch of that skill |

Confidence: **High** on rows 3–5 (`plugins.md` §7.7 plus the schema). **Medium** on row 1
— no monitor config watcher exists in the binary, but I could not test a live edit.

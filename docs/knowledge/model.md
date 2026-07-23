# Model

> Which model runs, how hard it thinks, and what it falls back to — the surface with more precedence
> layers than any other, several of them off-disk · **Editable config** · **mixed timing**: `model`
> is **read-once**, effort/thinking are **live**

## What it is

Model configuration is a family of settings keys that select the model (`model`), constrain the
selectable set (`availableModels`, `enforceAvailableModels`), remap IDs per provider
(`modelOverrides`), define a fallback chain (`fallbackModel`), and tune reasoning (`effortLevel`,
`alwaysThinkingEnabled`, `fastMode`). Two facts dominate the design: **`model` is read-once and
unvalidated** — editing the file does nothing to a running session, and a typo produces no error
until the first message fails; and **the effective model is not computable from disk** — session
`/model` state, restored-transcript models, and org policy are all off-disk. ccstack shows
*configured*, resolves the alias explicitly, and says plainly what it cannot know.

## Where it lives

All model keys live in the standard settings files (`~/.claude/settings.json`, project
`settings.json`, `settings.local.json`, managed policy). Adjacent **env vars beat every settings
key**: `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU,FABLE}_MODEL`,
`CLAUDE_CODE_EFFORT_LEVEL`. The ground truth for what *actually ran* is off in the transcript's
`modelUsage` field (read-only). On this machine, `~/.claude/settings.json` carries `model`,
`effortLevel`, and — per the format research — `alwaysThinkingEnabled`; no `availableModels`,
`modelOverrides`, `fallbackModel`, or managed keys exist (a personal, non-enterprise setup).

## Configuration

### The full key inventory

| Key | Type | Merge class | Reload |
|---|---|---|---|
| `model` | string | **replace** (scalar) | **read-once** → `/model` or restart |
| `availableModels` | string[] | concat+dedupe, **except managed replaces** | startup |
| `enforceAvailableModels` | boolean | replace (**managed only**) | startup |
| `modelOverrides` | `Record<string,string>` | **deep-merge per key** | startup |
| `fallbackModel` | **string[]** | **does NOT merge** | read-once |
| `advisorModel` | string | replace | read-once |
| `effortLevel` | enum | replace | **live** |
| `alwaysThinkingEnabled` | boolean | replace | **live** |
| `fastMode` | boolean | replace | live |
| `fastModePerSessionOptIn` | boolean | replace | startup |
| `ultracode` | boolean | n/a (**session-scoped**) | session |

### `model` — what it accepts

Four forms are all legal in the same field, differing in whether the selection **floats** (tracks
new releases) or **pins**:

| Form | Example | Behavior |
|---|---|---|
| Family alias | `opus`, `sonnet`, `haiku`, `fable` | newest version of that family for your provider — floats |
| Special alias | `default`, `best`, `opusplan` | `default` clears overrides → account/org default; `best` = Fable 5 where available else latest Opus; `opusplan` = Opus in plan mode, Sonnet in execution |
| Context-window alias | `opus[1m]`, `sonnet[1m]`, `opusplan[1m]` | the 1M-token variant |
| Full model ID | `claude-opus-4-8`, `claude-fable-5` | pins a version — does not float |

The owner has held **both** `"opus"` (floating — resolves to `claude-opus-4-8` today on the
Anthropic API, and will silently become Opus 4.9 when it ships) and `"claude-fable-5"` (pinned) in
the last day. They are not two syntaxes for the same thing, and a picker must render the resolution
inline and label the difference (*"tracks the newest Opus"* vs *"pinned"*).

### The other keys, precisely

- **`availableModels`** is **tri-state**: absent = all models; `[]` = only the default; non-empty =
  only listed. Managed sources **replace** rather than merge (2.1.175+). It restricts *named*
  selections but **not** the Default picker row — that hole is closed only by `enforceAvailableModels`
  (which is a no-op when `availableModels` is unset/`[]`, and cannot lock a user out of every model).
- **`modelOverrides`** is an **open map** — Anthropic ID → provider-specific ID (a Bedrock ARN, a
  Foundry deployment). Deep-merges per key. A value here also counts as a "recognized model id" for
  the validation check below.
- **`fallbackModel`** is `string[]` despite the **singular name** — tried in order when the primary
  is overloaded/unavailable; `"default"` expands to the account default; capped at 3 after dedupe;
  `--fallback-model` beats the setting.
- **`effortLevel`** is `low|medium|high|xhigh` — **`max` and `ultracode` are rejected in the
  settings file** (session-only, via `/effort`). An invalid value silently falls back to undefined
  (`.catch(void 0)`), so the user gets model-default effort with no indication.
- **`alwaysThinkingEnabled`** is **tri-state in effect, boolean in type**: `false` disables; `true`
  or **absent** both enable. Absent ≠ off — a checkbox that renders absent as unchecked is lying.

### Validation — three behaviors for the same bad string

| Entry point | Validated? | Failure mode |
|---|:--:|---|
| `/model` picker, Agent SDK `setModel()`, Desktop | **yes** (2.1.200+, Anthropic API) | rejected immediately; session keeps its model |
| **the `model` settings key**, `--model`, `ANTHROPIC_MODEL` | **NO** | accepted silently, **fails on the first request** |

"Recognized" on the Anthropic API = a known alias, a `/model` picker entry, **any name starting with
`claude-`**, or a value in `modelOverrides`. On other providers the check is skipped. **ccstack must
validate before writing — Claude Code will not.**

## How the data is structured and exposed

### On-disk — the owner's live values (harvested read-only)

`/Users/maverick/.claude/settings.json`:

```json
{
  "model": "opus",
  "effortLevel": "high"
}
```

`effortLevel: "high"` is the Opus 4.8 default — currently a no-op, but it pins the value against a
future model whose default differs. The format research (`models.md` §1.1) recorded
`alwaysThinkingEnabled: false` here too; the current live file omits it — a live illustration of the
**two-writer field** (`/config` writes `alwaysThinkingEnabled`, `/model` writes `model`), which is
exactly why ccstack must re-read immediately before every render and write. `model` was observed
changing from `"claude-fable-5"` to `"opus"` mid-research, written by a concurrent `--model opus`
session.

A `modelOverrides` / `fallbackModel` shape (constructed from the schema — none exists on this
machine):

```json
{
  "modelOverrides": {
    "claude-opus-4-8": "arn:aws:bedrock:us-east-1:…:inference-profile/us.anthropic.claude-opus-4-8-v1:0"
  },
  "fallbackModel": ["claude-sonnet-5", "claude-haiku-4-5"]
}
```

### How ccstack's type model represents it — `app/server/src/core/effective-config.ts`

Each model key is classified by `classifyKey` into the merge class that decides its resolution — and
the three "trap" keys land in three different classes:

```ts
// availableModels → array-concat-dedupe (among user/project/local)
const ARRAY_CONCAT_DEDUPE_KEYS = new Set([ /* … */ "availableModels", /* … */ ]);

// modelOverrides → open-map-deep-merge (per key, higher tier wins per key)
const OPEN_MAP_DEEP_MERGE_KEYS = new Set([ /* … */ "modelOverrides", /* … */ ]);

// fallbackModel → the ONLY member of NON_MERGING_KEYS → classified as "scalar-override"
const NON_MERGING_KEYS = new Set(["fallbackModel"]);
```

The consequence is structural, not incidental. In `computeEffectiveKey`, the `"scalar-override"`
branch picks `definingTiers[0]` — the single highest-precedence tier that defines the key — and
returns **its whole value**. For `fallbackModel` that means the highest-precedence file supplying the
chain **discards every lower chain wholesale**: a user-scope `["claude-sonnet-5","claude-haiku-4-5"]`
plus a project-scope `["claude-opus-4-6"]` yields `["claude-opus-4-6"]` — the two user entries
vanish. A merging engine would produce a wrong three-element chain; classifying `fallbackModel` as
non-merging is what prevents that. `model` itself is also `"scalar-override"` (highest tier wins),
and each `EffectiveValue` carries `winningSource` (the tier that won) plus `contributingSources`.

### HTTP surface — `app/server/src/index.ts`

`GET /api/model` exposes configured model keys, every contributing source, the winning source,
and effect timing. Reviewed mutation routes set or remove user/project/local values without
claiming to know the running session model.

### The precedence chain — nine layers, four off-disk

Highest wins:

| # | Layer | On disk? |
|---|---|:--:|
| 1 | `/model` **during the session** (also **writes** to user settings, 2.1.153+) | **no** |
| 2 | `--model` flag | no (session) |
| 3 | `ANTHROPIC_MODEL` env var | (env) |
| 4 | **restored transcript model** (`--resume`/`--continue`) | **no** |
| 5 | managed/policy `model` | yes |
| 6 | project/local `model` | yes |
| 7 | user `model` — **the owner's `"opus"`** | yes |
| 8 | **organization default model** | **no** (server-side, read once at startup) |
| 9 | account-type runtime default | no |

Two independent restrictions apply on top: `availableModels` (client-enforced, from settings) and
**org model restrictions** (server-enforced, 2.1.187+). Layers 1, 4, 8 and the org restriction set
are **not on disk** — a hard, permanent limit on the effective-config engine, not a research gap.

## How ccstack handles it

- **Tier:** Editable config (model keys live inside `settings.json`).
- **Effect timing — three stories in one panel.** `model` is **read-once** ("Applies to new
  sessions. Run `/model` to switch now." — never "restart", never "immediately"); `effortLevel` and
  `alwaysThinkingEnabled` are **live** ("Applies live."); `fallbackModel`/`availableModels`/
  `modelOverrides` are **new session**. A single panel-level chip would be wrong for at least one
  control — the chips must be per-control.
- **Toggle:** editing the relevant key in one scope through dry-run → apply.
- **Reads:** show `model` per settings file with provenance and **re-read on every render** (two
  writers, ~17 live sessions); render `fallbackModel` **per-source with the winner marked, never
  concatenated**; render `modelOverrides` per key; treat `availableModels`/`enforceAvailableModels`
  as policy (usually read-only, managed scope); read the transcript `modelUsage` for "what actually
  ran".
- **Writes:** `model` — **validate before writing** (mirror Claude Code's recognizer: a known alias,
  any `claude-` string, or a `modelOverrides` key; skip on non-Anthropic providers) and warn the
  running session is unaffected; `alwaysThinkingEnabled` — a **tri-state** control (on / off /
  default-on), never a checkbox; `effortLevel` — restrict to the four persistable values;
  `fallbackModel` — warn that a high-scope write discards lower chains; `availableModels`/
  `modelOverrides` — read-only by default; `ultracode` — never write (session-scoped).

## Honest constraints

- **`model` is read-once.** Editing the file changes nothing in a running session. `ConfigChange`
  fires (the file is re-read) but the model consumer does not re-derive. This is the #1 way a model
  picker lies — the chip must say "run `/model` or new session," and mean it.
- **`model` is unvalidated at write time.** A typo produces no error at write and no error at
  startup — only a broken session on the first message. ccstack must validate itself.
- **`fallbackModel` is an array that does not merge** — the sharpest edge here, and a mandatory
  golden-fixture case. A correct-looking merge produces a wrong answer.
- **`alwaysThinkingEnabled` absent = enabled**, inverting boolean intuition. The owner's config has
  historically held an explicit `false` (an active opt-out) that a naive UI renders identically to
  absent — the *enabled* state.
- **`availableModels` merging is conditional** — concat+dedupe among user/project/local, **hard
  replace when a managed source defines it** (2.1.175+). Correct for this machine (no managed
  settings), wrong for any enterprise install. `enforceAvailableModels: true` with `availableModels`
  unset/`[]` is a **silent no-op** ccstack should render as such, not as an active restriction.
- **`effortLevel` invalid → silent fallback to undefined**; `max`/`ultracode` are rejected in
  settings — a picker offering them writes config that cannot persist.
- **The effective model is not computable from disk.** Session `/model` state, restored-transcript
  model, org default, and org restrictions are all off-disk. The honest picker separates *"what is
  set"* from *"what is running"* and marks the running line **unknown for other sessions**.
- **Two writers, ~17 sessions.** `model` and `alwaysThinkingEnabled` are written by Claude Code
  itself; a race was captured mid-research. Re-read immediately before writing, write the minimal
  delta, and surface a "changed externally" state rather than clobbering.
- **`modelOverrides` deep-merge is High-by-construction, Medium-by-observation** — fixtured but not
  behaviorally observed (no real Bedrock/Vertex provider on this machine); it inherits the proof from
  `skillOverrides`/`enabledPlugins`, same `S.record` schema class.

## Build status

**Built for configured values and scoped writes.** `/api/model` and the Model screen show the
configured value, winning source, all contributing sources, and per-key effect timing. User,
project, and local values can be set or removed through reviewed minimal JSON changes. Editors
understand booleans, persisted effort values, model lists, provider mappings, and the non-merging
fallback-chain warning; the default edit target follows the actual winning editable scope.

The screen deliberately reports the running model as unknown. Still pending: transcript-backed
runtime history, environment-variable precedence, organization restrictions, and a live `/model`
bridge.

## Source

`docs/formats/models.md` (§1 key inventory + live values, §2 `model` accepts/validation/read-once,
§3 `availableModels`/`enforceAvailableModels`/`modelOverrides`, §4 the `fallbackModel` non-merge
trap, §5 effort/thinking, §6 the 9-layer precedence chain, §7 per-key effect timing, §8 doc-vs-
reality, §9 the non-lying picker). `docs/formats/settings.md` §3.3 (per-key rows).
`merge-semantics-tests.md` §1.4 (the mid-research `model` write), §3 (open-map deep-merge proof).
Type model: `app/server/src/core/effective-config.ts` (`NON_MERGING_KEYS`,
`OPEN_MAP_DEEP_MERGE_KEYS`, `ARRAY_CONCAT_DEDUPE_KEYS`, `computeEffectiveKey`'s scalar-override
branch).

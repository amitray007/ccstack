# Format reference — Model configuration

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: official docs (`/en/model-config`, `/en/settings`) + `strings -a` against the
> 2.1.215 Mach-O binary + the live corpus (`~/.claude/settings.json`).
> **Where docs and reality disagree, reality is recorded and called out in §8.**
>
> Everything was read-only. **`model` in particular was never written** — it is the one
> key on this machine observed changing under a live session
> (`merge-semantics-tests.md` §1.4), and ~17 sessions are running against this config.
>
> Closes the model-config gap in `docs/surface-inventory.md` §2.3.
>
> **Relationship to `settings.md` §3.3:** that section already carries a correct one-line
> row per key. This document is the *expansion*: exact schemas from the binary, the
> resolution rule for aliases, the full precedence chain, and per-key reload semantics.
> Where §3.3 and this file agree, §3.3 is not repeated; where this file **corrects**
> §3.3, it is flagged in §8.

Doc sources:
- https://code.claude.com/docs/en/model-config (primary)
- https://code.claude.com/docs/en/settings (key reference, precedence)
- https://code.claude.com/docs/en/server-managed-settings (managed precedence)

---

## 1. The key inventory

Every model-related settings key in the 2.1.215 schema. All confirmed by extracting the
zod `.describe()` strings from the binary.

| Key | Type | Scope | Merge class | Reload | Version |
|---|---|---|---|---|---|
| `model` | string | all | **replace** (scalar) | **read-once** → `/model` or restart | — |
| `availableModels` | string[] | all (**managed in practice**) | concat + dedupe, **except managed replaces** | startup | — |
| `enforceAvailableModels` | boolean | **managed only** | replace | startup | 2.1.175+ |
| `modelOverrides` | `Record<string,string>` | all (**managed in practice**) | **deep-merge per key** | startup | — |
| `fallbackModel` | **string[]** | all | **does NOT merge** | read-once | — |
| `advisorModel` | string | all | replace | read-once | alias support 2.1.170+ |
| `effortLevel` | enum | all | replace | **live** | `xhigh` 2.1.111+ |
| `alwaysThinkingEnabled` | boolean | all | replace | **live** | — |
| `fastMode` | boolean | all | replace | live | Opus 4.8 default 2.1.154+ |
| `fastModePerSessionOptIn` | boolean | all | replace | startup | — |
| `ultracode` | boolean | **session-scoped** | n/a | session | — |

Adjacent env vars (not settings keys, but they beat every settings key — see §4):
`ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`,
`ANTHROPIC_DEFAULT_HAIKU_MODEL`, `ANTHROPIC_DEFAULT_FABLE_MODEL`,
`CLAUDE_CODE_EFFORT_LEVEL`.

### 1.1 Live values on this machine

From `/Users/maverick/.claude/settings.json` (user scope):

```json
{
  "model": "opus",
  "alwaysThinkingEnabled": false,
  "effortLevel": "high"
}
```

No `availableModels`, `modelOverrides`, `fallbackModel`, or `enforceAvailableModels`
anywhere in the user's config — consistent with a personal (non-enterprise) setup,
since three of those four are documented as *"typically set in managed settings by
enterprise administrators."*

**`model` has been observed changing during this research corpus.** It was
`"claude-fable-5"` and became `"opus"` at 20:02:26 on 2026-07-20, written by a
concurrent user session launched with `--model opus`. Full attribution evidence is in
`merge-semantics-tests.md` §1.4. This is the single most important operational fact in
this document — see §6.

---

## 2. `model` — the primary key

### 2.1 What it accepts

Four accepted forms, all valid in the same field:

| Form | Example | Notes |
|---|---|---|
| **Family alias** | `opus`, `sonnet`, `haiku`, `fable` | Resolves to the newest version of that family for your provider. Updates over time |
| **Special alias** | `default`, `best`, `opusplan` | Not family aliases — see the table below |
| **Context-window alias** | `opus[1m]`, `sonnet[1m]`, `opusplan[1m]` | Selects the 1M-token context variant |
| **Full model ID** | `claude-opus-4-8`, `claude-fable-5` | Pins a version. On non-Anthropic providers: a Bedrock inference-profile ARN, a Foundry deployment name, or a Vertex version name |

**Both the user's historical values are legal**: `claude-fable-5` (full ID, pinned) and
`opus` (family alias, floating). They are not two syntaxes for the same thing — they
differ in whether the selection tracks new releases.

Special aliases in full:

| Alias | Behavior |
|---|---|
| `default` | Clears any model override, reverting to the account-type recommended model, or the **organization default model** when an admin has set one. Explicitly *"not itself a model alias"* |
| `best` | Fable 5 where the org has access, otherwise the latest Opus |
| `opusplan` | Opus during **plan mode**, then Sonnet for execution |
| `<family>[1m]` | The 1M-context variant. `sonnet[1m]` is a **no-op** when `sonnet` already resolves to Sonnet 5 (native 1M window); it matters behind an LLM gateway |

### 2.2 The alias resolution rule

> An alias names a **family**; the version it resolves to is decided at runtime by
> **provider**, then narrowed by `availableModels`, then narrowed by organization
> restrictions.

Provider resolution (documented; this machine is on the Anthropic API):

| Provider | `opus` → | `sonnet` → |
|---|---|---|
| **Anthropic API** | **Opus 4.8** | **Sonnet 5** |
| Claude Platform on AWS | Opus 4.8 | Sonnet 4.6 |
| Amazon Bedrock, Google Cloud Agent Platform | Opus 4.8 | Sonnet 4.5 |
| Microsoft Foundry | Opus 4.6 | Sonnet 4.5 |

*(Before v2.1.207, `opus` resolved to Opus 4.7 on Claude Platform on AWS and Opus 4.6 on
Bedrock / Google Cloud.)*

So the user's `"model": "opus"` resolves to **`claude-opus-4-8`** today, and will
silently become Opus 4.9 when that ships. Their previous `"claude-fable-5"` would not
have moved.

Narrowing by allowlist (§3.1): on the Anthropic API and Claude Platform on AWS, a family
alias resolves to **the newest version of its family that the allowlist permits**. With
`availableModels: ["sonnet", "claude-opus-4-6"]`, both `/model opus` and `--model opus`
select Opus 4.6 and show a notice naming both the requested and the substituted model.
*(Before v2.1.205 an alias whose newest version was outside the list was rejected
outright, even when an older permitted version existed.)*

On providers with provider-specific deployment IDs (Bedrock, Google Cloud, Foundry,
Mantle) there is no family concept, so a blocked alias is rejected/replaced instead.

### 2.3 Validation — three different behaviors for the same bad string

This is subtle and directly shapes what ccstack can promise about a model picker.

| Entry point | Validated? | Failure mode |
|---|:--:|---|
| Agent SDK `setModel()`, Desktop app | **yes** (2.1.200+, Anthropic API only) | Rejected immediately: `Model "<name>" is not a recognized model id.` Session keeps its current model |
| `/model <name>` picker | **yes**, same check | Same rejection |
| **The `model` settings key** | **NO** | Accepted silently, fails on the **first request** with *"There's an issue with the selected model"* |
| `--model` flag | **NO** | Same as above |
| `ANTHROPIC_MODEL` env var | **NO** | Same as above |

What counts as "recognized" on the Anthropic API: a model alias, an entry from the
`/model` picker, **any name starting with `claude-`**, or a value configured as a custom
model option or in `modelOverrides`. On every other provider the check is skipped
entirely, because the provider defines the names.

> **This is the central constraint on ccstack's model picker.** Writing a typo into
> `settings.json.model` produces **no error at write time and no error at startup** —
> it produces a broken session on the first message. ccstack must do its own
> validation before writing, because Claude Code will not. See §9.2.

### 2.4 `model` is read-once — the exact reload story

`settings.md` §3.13 classes `model` as **read-once → `/model`**. Confirmed, with
precision that matters:

| Event | Does the running session's model change? |
|---|:--:|
| ccstack edits `model` in `~/.claude/settings.json` | **NO** |
| ccstack edits `model` in project `settings.json` | **NO** |
| `ConfigChange` hook fires on that edit | Yes, the file **is** re-read (proven in `merge-semantics-tests.md` §6) — but the model consumer does not re-derive |
| User runs `/model` | Yes, immediately |
| User starts a new session | Yes |

The distinction proven in `merge-semantics-tests.md` §6 is exactly the one that bites
here: **`ConfigChange` firing proves the file was re-read; it does not prove every
consumer re-derives its state.** For `model`, it demonstrably does not.

Two further wrinkles:

- **Resumed sessions ignore the setting entirely.** `--resume`, `--continue`, and the
  `/resume` picker keep the model the transcript was saved with, *regardless of the
  current `model` setting*. This deliberately prevents another session's `/model` choice
  from changing the model on resume. Exception: if the restored model was retired or is
  excluded by `availableModels`, it falls through to normal precedence. On
  provider-specific-ID providers the transcript model is not restored at all.
- **`/model` writes back.** As of v2.1.153, `/model` **saves your choice to the `model`
  field in user settings** (Enter = switch and save; `s` = session only). This is what
  changed the user's file at 20:02 (§1.1). In non-interactive `-p` mode (2.1.205+) the
  choice applies to the session only and is not saved.

> **`model` is a two-writer field.** ccstack writes it; so does Claude Code's own
> `/model`. Any ccstack cache of this value is stale the moment a user presses Enter in
> a picker in any of ~17 live sessions. Re-read before display, always.

---

## 3. `availableModels`, `enforceAvailableModels`, `modelOverrides`

### 3.1 `availableModels` — the allowlist

Binary schema, verbatim:

```js
availableModels: S.array(S.string()).optional().describe(
  'Allowlist of models that users can select. Accepts family aliases ("opus" allows any opus version), version prefixes ("opus-4-5" allows only that version), and full model IDs. If undefined, all models are available. If empty array, only the default model is available. Typically set in managed settings by enterprise administrators.')
```

Three entry granularities, all valid in one array: family alias (`sonnet`), version
prefix (`claude-sonnet-4-5`), full ID (`claude-sonnet-4-5-20250929`).

**Tri-state, not boolean** — the same pattern `settings.md` §2.4 records for
`strictKnownMarketplaces` and `allowedMcpServers`:

| Value | Meaning |
|---|---|
| **absent** | All models available |
| **`[]`** | Only the **default** model available |
| non-empty | Only listed models selectable |

Where it applies: the `/model` picker, `--model`, `ANTHROPIC_MODEL`, the `model`
setting, subagent frontmatter `model`, fallback chains, and — since 2.1.176 — the
`ANTHROPIC_DEFAULT_*_MODEL` variables, which **cannot redirect an allowed alias to a
model outside the list**.

Where it does **not** apply: the **Default** picker option, unless
`enforceAvailableModels` is also set (§3.2).

**Merge behavior — a documented special case.** This is the one place model settings
break the normal precedence rules:

> When the **highest-precedence managed settings source** defines `availableModels`,
> **that list alone applies**: user, project, and local entries cannot extend it, and
> admin-deployed managed sources **do not merge with each other** — a list in a managed
> settings file is ignored when server-managed settings deliver any keys. Otherwise,
> lists from user, project, and local settings are **concatenated and deduplicated**
> like other array settings.
>
> *(As of v2.1.175 the managed list replaces lower-precedence entries; earlier versions
> merged them.)*

So `availableModels` is **conditionally merging**: concat+dedupe among user/project/
local, hard replace when managed defines it. `settings.md` §3.3 says "Merged + deduped
across levels", which is right for the common case and incomplete for the managed case.
Flagged in §8.

Confidence: **High** — explicitly documented, and consistent with the
managed-source precedence model in `/en/server-managed-settings`.

### 3.2 `enforceAvailableModels`

```js
enforceAvailableModels: S.boolean().optional().describe(
  "When true and availableModels is a non-empty array, the Default model selection is also constrained: if the default model for the user tier is not in availableModels, Default resolves to the first allowed availableModels entry instead. Has no effect when availableModels is unset or empty.")
```

The **only** way to stop a user reaching a non-allowlisted model via the picker's
Default row. Without it, `availableModels` restricts *named* selections while Default
still resolves to the account-type runtime default — a hole enterprises reliably
discover the hard way.

Deliberate safety property: **it cannot lock a user out of every model.** With
`availableModels: []` the account-type Default remains usable regardless. And when
`availableModels` is non-empty but no entry resolves to an allowed, available model,
enforcement is **skipped** and Default resolves to the account-type default, with a
warning visible only under `--debug`.

> ccstack should render `enforceAvailableModels: true` alongside an `availableModels`
> that is unset or `[]` as a **no-op with an explanation**, not as an active
> restriction. Also worth surfacing: an `availableModels` list where no entry resolves
> is silently non-enforcing, and the only signal is a `--debug`-only warning. That is
> precisely the class of invisible failure ccstack exists to make visible.

### 3.3 `modelOverrides` — open-map deep-merge

```js
modelOverrides: S.record(S.string(), S.string()).optional().describe(
  'Override mapping from Anthropic model ID (e.g. "claude-opus-4-6") to provider-specific model ID (e.g. a Bedrock inference profile ARN). Typically set in managed settings by enterprise administrators.')
```

A `Record<string,string>` — an **open map**, the class `merge-semantics-tests.md` §3
proved **deep-merges per key with per-key precedence**, decisively, via `skillOverrides`
and `enabledPlugins`.

`modelOverrides` was **fixtured but not separately observed** in those tests (§3.5:
*"no observable behavioral signal without a real provider"*). It carries the identical
schema shape (`S.record` / `additionalProperties`), so it inherits the proof.

| Aspect | Rule | Confidence |
|---|---|---|
| Cross-scope merge | **Deep-merge per key**; higher tier wins per key | **High by construction, Medium by direct observation** |
| Unknown keys | Ignored | High (`settings.md` §3.3) |

Practical shape: keys are **Anthropic** model IDs, values are **provider** IDs.

```json
{
  "modelOverrides": {
    "claude-opus-4-8": "arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.anthropic.claude-opus-4-8-v1:0"
  }
}
```

A value in `modelOverrides` also counts as a **recognized model id** for the §2.3
validation check — so it is a legitimate way to make a custom string acceptable to
`setModel()`.

**No `modelOverrides` exists on this machine** — no example available from the live
corpus; the block above is constructed from the schema description.

---

## 4. `fallbackModel` — an array, and it does not merge

### 4.1 It is `string[]`, not `string`

```js
fallbackModel: S.array(S.string()).optional().describe(
  'Fallback model(s) tried in order when the primary model is overloaded or unavailable. Each element accepts a model name or alias; "default" expands to the default model. CLI --fallback-model takes precedence.')
```

`settings.md` §3.3 already has this right (`string[]`). Recording it prominently because
the **name is singular and the type is plural** — a naive typed reader will get this
wrong, and a schema-derived form control would render a text input instead of a list.

```json
{
  "fallbackModel": ["claude-sonnet-5", "claude-haiku-4-5"]
}
```

Semantics:
- Tried **in order** when the primary is overloaded or unavailable.
- Each element takes a name **or** an alias.
- `"default"` expands to the account default (and, under `enforceAvailableModels`, to
  the enforced Default).
- An element not permitted by `availableModels` is **dropped when the chain is read**
  and never tried.
- `--fallback-model` takes precedence over the setting.
- Capped at 3 after dedupe (`settings.md` §3.3).

### 4.2 The non-merge trap — verified

`settings.md` §2.4 flags `fallbackModel` as **non-merging**, High confidence,
"explicitly documented". **Confirmed and expanded**:

> **The highest-precedence file that defines `fallbackModel` supplies the entire chain.**
> Lower-precedence entries are not appended, not prepended, not deduped in — they are
> discarded wholesale.

This makes it the sharpest edge in model config, because it is an **array that does not
behave like other arrays**. `settings.md` §10.6 already calls out that the blanket
"arrays merge across scopes" summary is wrong for exactly this key.

Concretely: a user-scope `["claude-sonnet-5", "claude-haiku-4-5"]` plus a project-scope
`["claude-opus-4-6"]` yields an effective chain of **`["claude-opus-4-6"]`** — the two
user entries vanish. A merging engine would produce a three-element chain and be wrong.

> **ccstack must render `fallbackModel` per-source with the winner marked, never as a
> concatenated list.** This is a golden-fixture test case, not an implementation detail:
> it is the one model key where a correct-looking merge produces a wrong answer.

Confidence: **High** — documented in both the settings reference and the schema
(*"CLI --fallback-model takes precedence"*), and structurally consistent with the other
replace-class keys in `settings.md` §2.4.

### 4.3 Automatic fallback also happens without this key

Independent of `fallbackModel`: Fable 5 runs safety classifiers for cybersecurity and
biology content, and a flagged request is **re-run on the provider's default Opus
model** with a transcript notice. On the Anthropic API that is Opus 4.8.

ccstack should not present `fallbackModel` as the only source of model switching — the
transcript's `modelUsage` field is the ground truth for what actually ran.

---

## 5. Effort and thinking

### 5.1 `effortLevel`

```js
effortLevel: S.enum(["low","medium","high","xhigh"]).optional().catch(void 0)
  .describe("Persisted effort level for supported models.")
```

Four values. Note `.catch(void 0)` — **an invalid value silently falls back to
undefined** rather than erroring. ccstack's validator should still reject bad values at
write time, because the silent fallback means the user gets model-default effort with no
indication their setting was discarded.

`settings.md` §3.3 records the rejected values and model defaults; not repeated. The two
facts worth restating for a picker:

- **`max` and `ultracode` are rejected in the settings file.** They are session-only,
  via `/effort` or `CLAUDE_CODE_EFFORT_LEVEL`. A picker offering five or six options is
  offering values that cannot be persisted.
- **Reload: live.** Unlike `model`, this is watched.

The user's live value is `"high"`, which is also the default for Opus 4.8 — i.e.
currently a no-op, but it pins the value against a future model whose default differs.

### 5.2 `alwaysThinkingEnabled`

```js
alwaysThinkingEnabled: S.boolean().optional().describe(
  "When false, thinking is disabled. When absent or true, thinking is enabled automatically for supported models.")
```

**Tri-state in effect, boolean in type** — and the asymmetry matters:

| Value | Meaning |
|---|---|
| `false` | Thinking **disabled** |
| `true` | Thinking enabled automatically for supported models |
| **absent** | **Same as `true`** |

So absent ≠ off. This is the *opposite* of the `enabledPlugins` tri-state
(`plugins.md` §7.3), where absent means "no opinion". A UI that renders this as an
unchecked box when absent is lying — absent is the *enabled* state.

The user has `alwaysThinkingEnabled: false` — an active, deliberate opt-out that would
be invisible if ccstack treated absent and false alike. Reload: **live**. Normally
written by `/config`, so this is another two-writer field.

### 5.3 `ultracode`

```js
ultracode: S.boolean().optional().catch(void 0).describe(
  "Enable ultracode for the session: xhigh effort plus standing dynamic-workflow orchestration. Session-scoped …")
```

**Session-scoped.** Not a durable config surface. ccstack should read it if present but
should not offer it as a persistent toggle — the schema's own description says
"typically" session-scoped, and `effortLevel` explicitly rejects `ultracode` as a value.

Related: `workflowKeywordTriggerEnabled` (default `true`) controls the `"ultracode"`
keyword trigger that opts a turn into the Workflow tool. That belongs to the workflows
surface, not here.

---

## 6. Precedence — the full chain

Model selection has **more precedence layers than any other surface**, because settings
precedence, CLI flags, env vars, session state, and server-side org policy all
participate. Highest wins:

| # | Layer | Notes |
|---|---|---|
| 1 | `/model` **during the session** | Immediate. Also **writes** to user settings (2.1.153+) |
| 2 | `--model` flag | Session only |
| 3 | `ANTHROPIC_MODEL` env var | Session only |
| 4 | **Restored transcript model** (`--resume` / `--continue`) | Beats the `model` setting, but loses to 1–3. Falls through if retired or allowlist-excluded |
| 5 | **Managed / policy settings** `model` | Startup header names the file that set it |
| 6 | Project / local settings `model` | |
| 7 | User settings `model` | The user's `"opus"` lives here |
| 8 | **Organization default model** (override mode) | Beats user/project/local `model`, but **loses to** `--model`, `ANTHROPIC_MODEL`, managed settings, and `--settings`. Read **once at startup** |
| 9 | Account-type runtime default | What `default` resolves to |

Two independent restrictions apply *on top* of whatever the chain selects:
`availableModels` (client-enforced, from settings) and **organization model
restrictions** (server-enforced, delivered with entitlements, 2.1.187+). A model is
selectable only if permitted by both. Org restrictions reach Anthropic API and LLM
gateway deployments only — not Bedrock, Google Cloud, Foundry, or Claude Platform on AWS.

> **ccstack cannot compute the effective model from files alone.** Layers 1, 4, 8, and
> the org restriction set are **not on disk** in any readable form. This is a hard limit
> on the effective-config engine, and the honest UI response is in §9.3.

---

## 7. Effect timing, per key

The precise answer to "when does this take effect", which the model picker must not lie
about:

| Key | Reload class | What the user must actually do |
|---|---|---|
| `model` | **read-once** | Run `/model`, or start a new session. **Editing the file does nothing to a running session** |
| `effortLevel` | **live** | Nothing. Watched |
| `alwaysThinkingEnabled` | **live** | Nothing. Watched |
| `fastMode` | live | Nothing |
| `fallbackModel` | read-once | New session |
| `advisorModel` | read-once | New session |
| `availableModels` | **startup** | New session. Managed-scope keys are startup-only by policy |
| `enforceAvailableModels` | startup | New session |
| `modelOverrides` | startup | New session |
| `fastModePerSessionOptIn` | startup | New session |

Note the split: the two keys the user actually has set beyond `model` (`effortLevel`,
`alwaysThinkingEnabled`) are **live**, while `model` itself is not. A single "Models"
panel therefore contains controls with *three different* effect-timing stories, and
a single panel-level chip would be wrong for at least one of them.

---

## 8. Doc vs reality

| # | Claim | Source | Reality | Impact |
|---|---|---|---|---|
| 1 | `availableModels` is "merged + deduped across levels" | `settings.md` §3.3 | **Conditionally.** Concat+dedupe among user/project/local; **hard replace** when the highest-precedence managed source defines it, and managed sources do not merge with each other (2.1.175+) | **Medium.** Correct for this machine (no managed settings), wrong for any enterprise install. §3.1 |
| 2 | `fallbackModel` is a `string` | the key's **name** | It is `string[]` — `settings.md` §3.3 already has this right; a schema-naive reader will not | Medium. Renders as the wrong control |
| 3 | Setting `model` changes the session's model | reasonable user expectation | **False.** Read-once; the file is re-read (`ConfigChange` fires) but the model consumer does not re-derive | **High.** The #1 way a model picker lies |
| 4 | A bad model string is caught | true for `/model` and the SDK | **False for the `model` settings key**, `--model`, and `ANTHROPIC_MODEL` — those fail on the first request instead | **High.** ccstack must validate itself. §2.3 |
| 5 | `alwaysThinkingEnabled` absent = off | boolean intuition | **Absent = enabled.** Only explicit `false` disables | Medium. Inverted-default bug in any checkbox UI. §5.2 |
| 6 | `effortLevel` accepts the values `/effort` offers | picker symmetry | `max` and `ultracode` are **rejected in settings** — session-only | Low–Medium. An over-generous picker writes invalid config |
| 7 | The effective model is computable from config files | the premise of an effective-config engine | **False.** `/model` session state, restored-transcript model, org default, and org restrictions are all off-disk | **High.** Bounds what ccstack can claim. §9.3 |

Items 3, 4, and 7 are the ones that shape the UI. None is a doc error — the docs state
each correctly — they are traps for an implementation that reasons from the schema alone.

---

## 9. ccstack guidance

### 9.1 Read

| Source | Read? | Notes |
|---|:--:|---|
| `model` in every settings file in the scope chain | **yes** | Show provenance. **Re-read on every render** — `/model` writes this from any live session |
| `availableModels` / `enforceAvailableModels` | **yes** | Render as *policy*, usually read-only (managed scope) |
| `modelOverrides` | **yes** | Open map; render per-key with provenance |
| `fallbackModel` | **yes** | **Per-source, winner marked.** Never concatenate |
| `effortLevel`, `alwaysThinkingEnabled`, `fastMode` | **yes** | Live keys |
| Transcript `modelUsage` field | **yes, for display** | The only ground truth for what model actually ran. Read-only (`transcripts.md`) |
| `ANTHROPIC_*` env vars in the `env` settings block | **yes** | They beat every settings key; a picker ignoring them will mispredict |

### 9.2 Write

| Key | Write? | Guardrails |
|---|:--:|---|
| `model` | **yes** | **Validate before writing** (§2.3) — Claude Code will not. Warn that a running session is unaffected |
| `effortLevel` | **yes** | Restrict the control to the four persistable values |
| `alwaysThinkingEnabled` | **yes** | Must be a **tri-state** control (on / off / default-on), not a checkbox |
| `fastMode`, `fastModePerSessionOptIn` | yes | — |
| `fallbackModel` | **yes, with a warning** | Writing it at a high-precedence scope **discards lower-scope chains entirely**. Show what will be lost, before writing |
| `availableModels`, `enforceAvailableModels`, `modelOverrides` | **read-only by default** | Managed-scope keys. If ccstack ever writes them at user scope, warn that a managed source will replace the list wholesale |
| `ultracode` | **no** | Session-scoped, not durable config |

**Validation ccstack must implement itself**, mirroring Claude Code's own recognizer:
accept a known alias (`default`, `best`, `opus`, `sonnet`, `haiku`, `fable`, `opusplan`,
plus `[1m]` variants), any string starting with `claude-`, or any key present in
`modelOverrides`. Reject everything else with the same message shape Claude Code uses.
On non-Anthropic providers, skip the check — the provider defines the names.

### 9.3 A model picker that does not lie

This is the design question the brief asks. The honest picker has four properties:

**1. Separate "what is set" from "what is running."**
They are different values and both matter. The panel should show:

```
Setting     model = "opus"            (user settings)
Resolves to claude-opus-4-8           (Anthropic API, today)
Running     — unknown for other sessions
```

The third line is the honest one. ccstack **cannot** know what a live session is using
(§6, §8 item 7). Offering a "current model" that is really "the configured model" is
exactly the lie to avoid.

**2. Show alias resolution explicitly.**
`opus` and `claude-opus-4-8` are not interchangeable — one floats, one pins. Render the
resolution inline and label the difference: *"tracks the newest Opus"* vs *"pinned"*.
The user has held both values in the last day, so this distinction is live for them.

**3. Per-control effect chips, not a panel chip.**
Three different timings coexist in one panel (§7):

| Control | Chip |
|---|---|
| Model | **"Applies to new sessions. Run `/model` to switch now."** |
| Effort level | **"Applies live."** |
| Extended thinking | **"Applies live."** |
| Fallback chain | **"Applies to new sessions."** |

The model chip must **not** say "restart Claude Code" — `/model` is the faster path and
the one the user will actually take. It must **not** say "applies immediately".

**4. Warn about the two-writer problem.**
`/model` writes `model`, and `/config` writes `alwaysThinkingEnabled`. Both are keys
ccstack also writes. With ~17 live sessions, a read-modify-write race is not theoretical
— it already happened once during this research (§1.1). ccstack should re-read
immediately before writing, write the minimal delta, and surface an "changed externally"
state rather than silently clobbering.

If `availableModels` is in force, the picker must additionally: filter the options,
show the substitution notice when an alias resolves to an older permitted version, and
render the **Default** row's true target (which depends on `enforceAvailableModels`).

### 9.4 Drift checks worth shipping

| # | Check | Live hit here? |
|---|---|:--:|
| 1 | `model` is a string Claude Code would not recognize → breaks on first request, silently until then | no |
| 2 | `enforceAvailableModels: true` with `availableModels` unset or `[]` → silent no-op | no |
| 3 | `availableModels` non-empty but no entry resolves → enforcement silently skipped, warning only under `--debug` | no |
| 4 | `fallbackModel` defined at multiple scopes → lower scopes silently discarded | no |
| 5 | `effortLevel` set to `max` / `ultracode` → rejected, silently falls back | no |
| 6 | `model` pinned to a full ID with a scheduled retirement date | **worth checking** — the user held `claude-fable-5` recently |
| 7 | `model` differs between user and project scope → startup header names the file, but only at startup | not surveyed |

None of checks 1–5 fire on this machine, which is itself a useful finding: the user's
model config is clean. Check 6 is the one with live relevance.

---

## 10. Unverified — stated honestly

| Claim | Status | Why not verified |
|---|---|---|
| `modelOverrides` cross-scope deep-merge | **High by construction, Medium by observation** | `merge-semantics-tests.md` §3.5: fixtured but no behavioral signal without a real Bedrock/Vertex provider. Inherits the proof from `skillOverrides`/`enabledPlugins`, same schema class |
| `availableModels` managed-replace behavior | **Documented, not observed** | Requires a managed-settings deployment. None exists on this machine |
| `fallbackModel` non-merge | **High** — documented in two places, schema-consistent | Not behaviorally probed; would require inducing an overload condition |
| Whether a mid-session `model` edit is ever picked up by any consumer | **High that it is not** | `ConfigChange` fires (proven) but the model is read-once (documented). Not directly probed; probing needs an interactive session, and `merge-semantics-tests.md` §6 records that the interactive path demanded a fresh login, which was not a safe action to take in a sandbox |
| Exact `[1m]` alias parsing rules | **Documented only** | Not probed |
| Org default model / org restrictions | **Not applicable + unverifiable** | Personal account; these arrive with server entitlements and are not on disk |

The last row is the important one for scoping: **two of the nine precedence layers in
§6 are server-side and invisible to ccstack by construction.** That is not a research
gap to close later — it is a permanent boundary the UI must be built around.

---

## 11. Summary for the plan

- **`model` is read-once and unvalidated.** Those two facts together define the picker:
  validate before writing, and never claim the change is live.
- **`fallbackModel` is an array that does not merge** — the sharpest edge here, and a
  mandatory golden-fixture case.
- **`alwaysThinkingEnabled` absent means enabled**, inverting boolean intuition. The
  user has an explicit `false` that a naive UI would render identically to absent.
- **`availableModels` merging is conditional** on whether a managed source defines it —
  a correction to `settings.md` §3.3's unqualified "merged + deduped".
- **Two writers, ~17 sessions.** `model` and `alwaysThinkingEnabled` are written by
  Claude Code itself; one such write was captured mid-research.
- **The effective model is not computable from disk.** Session `/model` state, restored
  transcript models, and org policy are all off-disk. ccstack shows *configured*, and
  says so.

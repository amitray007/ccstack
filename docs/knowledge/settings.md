# Settings

> `settings.json` — 125 keys across a 5-tier precedence chain, each with its own merge class · **Editable config** · **effect timing is per-key**

## What it is

`settings.json` is the central configuration file — permissions, hooks, env, model, statusline,
plugins, MCP enablement, UI, telemetry, and policy all live here as top-level keys. It is the
surface with the most keys (**125 documented, `additionalProperties: true` so more are legal**), the
most tiers (**5**), and the least uniform behaviour: different keys **merge differently** across
tiers, and different keys **take effect at different times** (live / read-once / startup). Getting
either wrong produces a silently-wrong effective config — which is the exact class of bug the app
exists to remove.

Two findings from the research materially changed ccstack's control surface: `skillOverrides`
(a real per-skill toggle) and `permissions.deny: ["Agent(name)"]` (a real per-agent toggle) both
exist here, contradicting the older "no native toggle" summary.

## Where it lives — the 5-tier precedence chain (highest wins)

| # | Tier | Path | Notes |
|---|---|---|---|
| 1 | **Managed / policy** | see [policy](policy.md) | Cannot be overridden by any lower tier — even CLI args. Read-only to ccstack |
| 2 | **CLI args** | `--settings`, `--model`, `--permission-mode`, … | Session-only; never written to disk |
| 3 | **Local** | `<repo-root>/.claude/settings.local.json` | Gitignored, personal-per-repo. **Location changed in v2.1.211** — now the git repo root (de-worktreed), not cwd |
| 4 | **Project** | `<cwd>/.claude/settings.json` | Committed, shared with the team |
| 5 | **User** | `~/.claude/settings.json` | Global default, lowest precedence |

`CLAUDE_CONFIG_DIR` relocates the `~/.claude` root — ccstack resolves it via `ConfigRoot` (D5) and
never hardcodes `$HOME/.claude`. Project settings load only from the **cwd's** `.claude/` — no
parent-directory fallback for `hooks` or most keys (commands and output styles *do* search
parents). `--setting-sources user,project,local` restricts which of tiers 3–5 load; `--bare` skips
hooks/plugins/CLAUDE.md; `--safe-mode` disables all customization but keeps managed policy.

**On this machine:** `/Library/Application Support/ClaudeCode/` does not exist — no managed tier.
`~/.claude.json` is a **separate** store (MCP user servers, per-project trust, onboarding) that is
*not* governed by this schema and is **read-only** to ccstack (D3) — do not conflate the two.

## Configuration — the 125-key reference, grouped by domain

`experimental` is an **undocumented namespace** for keys not yet promoted; treat like any unknown
key (preserve, never drop). Full per-key semantics live in `docs/formats/settings.md` §3; the
domains and the load-bearing keys:

| Domain | Representative keys |
|---|---|
| **Permissions & safety** | `permissions` (`allow`/`deny`/`ask`/`defaultMode`/`additionalDirectories`), `autoMode`, `useAutoModeDuringPlan`, `disableAutoMode`, `sandbox`, `disableSkillShellExecution`, `allowManagedPermissionRulesOnly` (managed) |
| **Hooks** | `hooks` (30 events), `disableAllHooks`, `allowManagedHooksOnly` (managed), `allowedHttpHookUrls`, `httpHookAllowedEnvVars` |
| **Model & inference** | `model`, `fallbackModel`, `availableModels`, `modelOverrides`, `advisorModel`, `effortLevel`, `fastMode`, `alwaysThinkingEnabled`, `agent`, `autoCompactEnabled`, `maxSkillDescriptionChars`, `skillListingBudgetFraction` |
| **Environment & auth** | `env`, `apiKeyHelper`, `awsAuthRefresh`, `awsCredentialExport`, `gcpAuthRefresh`, `forceLoginMethod`/`forceLoginOrgUUID` (managed), `forceRemoteSettingsRefresh` (managed), `policyHelper` (MDM-only) |
| **Plugins & marketplaces** | `enabledPlugins`, `extraKnownMarketplaces`, `pluginConfigs`, `strictKnownMarketplaces`/`blockedMarketplaces` (managed), `disableBundledSkills`, `skillOverrides`, `disableWorkflows` |
| **MCP** | `enabledMcpjsonServers`, `disabledMcpjsonServers`, `enableAllProjectMcpServers`, `allowedMcpServers`/`deniedMcpServers`, `allowManagedMcpServersOnly` (managed), `disableClaudeAiConnectors` |
| **Memory & instructions** | `claudeMd` (managed), `claudeMdExcludes`, `autoMemoryEnabled`, `autoMemoryDirectory`, `includeGitInstructions`, `outputStyle`, `plansDirectory` |
| **UI / terminal / statusline** | `statusLine`, `subagentStatusLine`, `theme`, `tui`, `viewMode`, `verbose`, `editorMode`, `axScreenReader`, `prefersReducedMotion`, `spinnerTipsOverride`, `spinnerVerbs`, `preferredNotifChannel`, `footerLinksRegexes`, `fileSuggestion`, `voice`, `companyAnnouncements` |
| **Agents / teams / worktrees** | `worktree`, `teammateMode`, `disableAgentView` (managed), `fileCheckpointingEnabled`, `cleanupPeriodDays` |
| **Remote control / channels / desktop** | `remoteControlAtStartup`, `disableRemoteControl`, `inputNeededNotifEnabled`, `agentPushNotifEnabled`, `channelsEnabled`/`allowedChannelPlugins` (managed), `sshConfigs`/`sshHostAllowlist` (managed) |
| **Telemetry** | `otelHeadersHelper`, `feedbackSurveyRate` — **the rest is env-var-only** (`OTEL_*`, `CLAUDE_CODE_ENABLE_TELEMETRY`), so the "telemetry" view must read from `env` |
| **Updates / attribution / misc** | `autoUpdatesChannel`, `minimumVersion`, `requiredMinimumVersion`/`requiredMaximumVersion` (managed), `attribution`, `parentSettingsBehavior` (managed), `$schema` |

**Scope column matters:** many keys are honored **only from the managed tier** (setting them in
user/project is a silent no-op); `footerLinksRegexes` is ignored in project/local; `autoMemoryDirectory`
is ignored in checked-in project settings for security. Writing a key where it's dead is a real
footgun — warn, don't write.

## How the data is structured and exposed

### On-disk shape — the real user file (redacted)

`~/.claude/settings.json` on this machine (structure only; values redacted):

```jsonc
{
  "env": { "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1", "CLAUDE_CODE_NO_FLICKER": "1" },
  "permissions": { "allow": [], "defaultMode": "auto" },
  "model": "<redacted>",
  "hooks": { "SubagentStart": [ { "matcher": "tldraw-offline", "hooks": [ { "type": "command", "command": "<redacted>" } ] } ] },
  "worktree": { "baseRef": "fresh" },
  "enabledPlugins": { "<plugin>@<marketplace>": true, "…": true },
  "extraKnownMarketplaces": { "<name>": { "source": { "source": "github", "repo": "<owner>/<repo>" } } },
  "alwaysThinkingEnabled": false, "effortLevel": "high",
  "skipDangerousModePermissionPrompt": true, "skipWorkflowUsageWarning": true,
  "verbose": false, "remoteControlAtStartup": false,
  "inputNeededNotifEnabled": true, "agentPushNotifEnabled": true, "voiceEnabled": false
}
```

Two real states ccstack must render without treating as errors: a **known marketplace with no
enabled plugin** (`shopify-ai-toolkit`), and `skipWorkflowUsageWarning` — **present and accepted by
the binary but absent from the 125-key schema** (legal because the top level is
`additionalProperties: true`). Project files are far sparser: across 11 real project files only **6
distinct top-level keys** appeared (`permissions`, `hooks`, `statusLine`, `enabledMcpjsonServers`,
`prefersReducedMotion`, `enabledPlugins`) — the 125-key schema is overwhelmingly user/managed-tier
surface.

### ccstack's type model

The scanner classifies each settings file as a `Surface` (`app/server/src/core/surface.ts`):

```ts
kind: "settings"   tier: "EditableConfig"   // SURFACE_TIER["settings"]
kind: "hooks"      tier: "EditableConfig"   // hooks live inside settings; kept distinct for UI grouping
```

Managed settings are a **separate kind** — `"managed-settings"` → `ReadOnlyPolicy` — which the R2
type gate makes physically un-writable (see [policy](policy.md)). `app/server/src/core/settings-sources.ts`
reads the real file at each tier's path into the `SourcedSettings[]` the engine consumes, and the
effective merged view is computed by `app/server/src/core/effective-config.ts` — **this module and
its golden fixtures ARE the verification path**, because there is no CLI oracle for merged settings.
The precedence order is a single exported constant (highest first):

```ts
// app/server/src/core/effective-config.ts
export const SETTINGS_PRECEDENCE: ProvenanceSource[] = [
  "policySettings",  // managed — cannot be overridden by anything lower
  "flagSettings",    // CLI args / --settings — session-only, never on disk
  "localSettings",   // <repo-root>/.claude/settings.local.json
  "projectSettings", // <cwd>/.claude/settings.json
  "userSettings",    // ~/.claude/settings.json (or the configured root)
];
```

`classifyKey(key)` is the merge-class dispatch — `hooks` → `hooks-union`, then the
open-map / object-deep-merge / array-concat-dedupe `Set`s below, else `scalar-override` (which is
also where the non-merging `fallbackModel` lands). This engine is **already in production use**:
the built Skills screen's `skillOverrides` resolution and its per-tier provenance run entirely
through `computeEffectiveKey`, so settings is not a future surface — it is the backbone the one
built surface stands on. (`settings-sources.ts` is deliberately R1u-scoped: it does not yet handle
`managed-settings.d/` drop-in merging or the `flagSettings` CLI tier — its own comment says so.)

### The merge semantics — per-key merge class, with confidence (the load-bearing part)

`classifyKey(key)` in `effective-config.ts` routes each key to one of five classes. These are the
**empirically pinned** rules (`merge-semantics-tests.md`), several of which refuted the merely
documented ones:

| Merge class | Behaviour | Keys (from the live `Set`s) | Confidence |
|---|---|---|---|
| **`scalar-override`** | Highest-precedence tier that defines it wins outright | Default for everything unlisted; **`fallbackModel` is here too — it explicitly does NOT merge** | High |
| **`array-concat-dedupe`** | All tiers' entries accumulate, dedup by value | `permissions.allow`/`deny`/`ask`, `permissions.additionalDirectories`, `allowedHttpHookUrls`, `httpHookAllowedEnvVars`, `availableModels`, `companyAnnouncements`, `blockedMarketplaces`, `allowedMcpServers`, `deniedMcpServers`, `claudeMdExcludes` | High |
| **`open-map-deep-merge`** | Deep-merge per key, higher tier wins per key | `enabledPlugins`, `extraKnownMarketplaces`, `pluginConfigs`, `skillOverrides`, `modelOverrides` | High (`merge-semantics-tests.md` §3) |
| **`object-deep-merge`** | Per-sub-key resolution, higher tier wins on leaf conflicts | `env`, `attribution`, `fileSuggestion`, `footerLinksRegexes`, `autoMode`, `sandbox` | High (sandbox upgraded Low→High) |
| **`hooks-union`** | Union of all matcher entries across all tiers; **dedup key includes `if`** | `hooks` | High |

Two subtleties ccstack must not lose:

- **Hooks dedup on `command` + `args` + `if`, not command alone.** `hookDedupKey` includes the `if`
  field — Anthropic's own security-guidance plugin ships five handlers differing only by `if`; the
  documented (wrong) rule collapses them to one and under-reports by four.
- **`permissions.allow` is mode-parameterized.** Under `defaultMode: "auto"`, wildcarded allow
  rules are silently dropped — blanket `Bash(*)`, wildcarded interpreters (`Bash(python:*)`,
  `Bash(node:*)`), package-manager `run *`, and **all** `Agent` allow rules. So the same settings
  produce a *different* effective allow list depending on the active mode. `EffectiveValue` carries
  a `droppedByMode` list for exactly this — presenting one view as "the" effective config without
  the mode would violate R4. (This is the live `Bash(python:*)`-inert defect from D7.)

Every `EffectiveValue<T>` carries `winningSource` (scalar keys only), `contributingSources` (all
tiers that contributed, highest first), and — for merged arrays/objects — no single winner. The
provenance vocabulary is Claude Code's **own** — `ProvenanceSource` = `policySettings` /
`flagSettings` / `localSettings` / `projectSettings` / `userSettings` — never invented synonyms.

### Read-once vs live — the effect-timing classes

| Class | Keys | Action to apply |
|---|---|---|
| **read-once → `/model`** | `model` | `/model` |
| **read-once → `/clear`** | `outputStyle` | `/clear` (system-prompt rebuild) |
| **read-once → new session** | `enabledMcpjsonServers`, `disabledMcpjsonServers`, `enableAllProjectMcpServers`, `agent`, `fallbackModel`, `advisorModel`, `includeGitInstructions` | restart |
| **startup-only** | all `managed` keys, `availableModels`, `autoUpdatesChannel`, `*Version`, `cleanupPeriodDays`, `worktree`, `teammateMode`, `axScreenReader`, `plansDirectory` | restart |
| **live (watched)** | `permissions`, **`hooks`** (D4), `env`, `statusLine`, `theme`, `verbose`, most UI keys | none — the file watcher applies them |

The effect-timing chip uses the `EffectStatus` shape in `app/server/src/core/diff.ts`
(`{ timing, label }`, `timing` ∈ `instant`/`live`/`reload-plugins`/`new-session`).

### HTTP surface

`GET /api/settings` exposes per-key effective values, every source opinion, category, effect
timing, dedicated-surface routing, and managed/hidden boundaries. Mutation preview/apply routes
set or remove one top-level key without a whole-file re-serialize.

## How ccstack handles it

- **Tier:** Editable config (except the managed tier, which is read-only policy).
- **Effect timing:** **per-key** — the chip must reflect the key's own class above, not a single
  blanket label. In particular, hook edits in settings files say **live** (D4), not "new session".
- **Toggle:** most controls are individual key writes. Notable real toggles this surface exposes:
  `enabledPlugins["p@m"]` (plugin), `skillOverrides["name"]` (non-plugin skill),
  `permissions.deny: ["Agent(name)"]` (subagent), `enabledMcpjsonServers`/`disabledMcpjsonServers`
  (MCP). `disableAllHooks` is the only hook toggle (global). Individual hooks and workflows have no
  per-item enable key.
- **Reads:** strict JSON only (all 13 real files parsed with a strict parser, 0 failures) — but
  read *tolerantly* enough not to crash on JSONC; treat unknown keys as legal; validate as
  **advisory, never a gate** (the schema lags the binary); record per-key source + byte range for
  provenance and jump-to-source.
- **Writes:** the forward-compat rule below.

### The forward-compat write rule (what W1 enforces)

**Never serialize a full in-memory model back over the file** — that is how ccstack would silently
delete keys from a newer Claude Code than the schema it was built against. Instead: re-read and
confirm mtime+hash match (else conflict, re-present); apply a **minimal targeted mutation** (set/
delete only the changed paths, every untouched key passes through byte-identically); **preserve key
order** (never reorder — the `.caudex-backup` comparison proves order is writer-dependent, and
gratuitous reordering produces meaningless git diffs that the git-based undo relies on); preserve
2-space indent and trailing-newline presence; **atomic write** (temp file in the same dir, fsync,
rename); back up before the first write per file **into the truth repo**, not beside the original.
This is the same discipline the W1 reformat defect (`docs/bugs/w1-reformat-defect.md`) exists to
guard.

## Honest constraints

- **The schema lags the binary.** `skipWorkflowUsageWarning` is live-and-accepted but not in the
  schema; the `permissionRule` regex is stricter than runtime (rejects documented `*`/`mcp__*`
  globs); `defaultMode`'s enum (`delegate`, no `manual`) disagrees with `--permission-mode`'s
  choices (`manual`, no `delegate`). Validate against **documented semantics**, treat a pattern
  failure as a hint, and never drop a key the schema can't find.
- **There is no settings CLI.** `claude config` does **not** exist in 2.1.215 — invoking it starts a
  *billed* session with `config` as the prompt. ccstack owns file I/O directly; `claude doctor` is
  the only read-only inspection command. Never invoke `claude` with an unrecognised subcommand.
- **Merge confidence must be shown, not hidden.** Where a class is inferred (a few long-tail cases),
  the UI must say so rather than assert a merged result as fact (R4). `symlinkDirectories`/
  `sparsePaths` array-merge and `hooks` event-level merge granularity remain the genuine unknowns.
- **`env` has three meaningful states** — absent, `""` (which CC treats as *unset* for provider
  selection), and a value. The editor must distinguish them; collapsing `""` to absent changes
  behaviour.
- **Some keys are silently dead where written** — `footerLinksRegexes` in project/local,
  `autoMemoryDirectory` in checked-in project settings. Warn, don't write.
- **Under `-p`/non-TTY, a settings file that fails validation is silently ignored** with no error
  dialog — so a malformed project file does nothing in headless runs. ccstack showing the parse
  error is genuinely new value.

## Build status

**Built.** The merge infrastructure remains the backbone of every scoped surface:

- `app/server/src/core/settings-sources.ts` builds the 5 precedence tiers from the real
  user/project/local/managed files.
- `app/server/src/core/effective-config.ts` (F4) implements `SETTINGS_PRECEDENCE` and the per-key
  merge-class dispatch (scalar-override / array-concat-dedupe / open-map-deep-merge), the rules
  empirically pinned in `merge-semantics-tests.md`.
- `app/server/src/core/settings-inventory.ts` and the settings operation routes expose the catalog,
  scope provenance, effective values, effect timing, and managed/hidden-value boundaries.
- The Settings screen supports search, source inspection, and reviewed generic JSON set/remove
  operations while preserving untouched bytes.
- Richer dedicated pages are linked for settings that need domain-specific controls.
- The Settings screen starts with a guided sandbox safety summary and editor. It shows effective
  posture, permission-derived boundary changes, resolved sandbox paths, credential coverage,
  excluded commands, and unsandboxed retry posture. Advanced JSON remains available; redacted
  unknown fields are restored from the source during preview so unrelated secrets are not exposed
  or overwritten.
- Common credential declarations and the unsandboxed-retry Ask checkpoint are separate reviewed
  operations. The UI never describes the sandbox as covering Read/Edit/Write tools and never claims
  that a saved configuration was verified at runtime.

## Source

`docs/formats/settings.md` (§1 precedence, §2 merge classes, §3 the 125-key reference, §4
permissions, §5 live corpus, §8 read/write rules, §10 doc-vs-reality). Engine:
`app/server/src/core/effective-config.ts`, `merge-semantics-tests.md`. Cross-refs: D3 (never write
`~/.claude.json`), D4 (hooks live), D5 (`ConfigRoot`), D7 (auto-mode drop / Audit), bug
`w1-reformat-defect.md`.

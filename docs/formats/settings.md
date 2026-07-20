# `settings.json` — Format Reference

> **Validated against Claude Code `2.1.215`** (native, commit `316ce99628e8`, darwin-arm64) on
> 2026-07-20. Authoritative key list derived from the JSON Schema at
> <https://json.schemastore.org/claude-code-settings.json> (draft-07, **125 top-level
> properties**, `additionalProperties: true`), cross-checked against
> <https://code.claude.com/docs/en/settings>, <https://code.claude.com/docs/en/permissions>,
> and the live files on this machine.
>
> This file **replaces §1, §8 (settings half), and the settings parts of §11/§12** of
> `docs/cc-surface-facts.md`. Where that summary and this file disagree, this file wins —
> see [§10 Doc-vs-reality discrepancies](#10-doc-vs-reality-discrepancies).

---

## 1. Settings files, scopes, and precedence

### 1.1 Precedence chain (highest wins)

| # | Tier | Path | Notes |
|---|------|------|-------|
| 1 | **Managed / policy** | see §1.2 | Cannot be overridden by any lower tier. |
| 2 | **CLI args** | `--settings`, `--permission-mode`, `--model`, `--allowedTools`, … | Session-only; never written to disk. |
| 3 | **Local** | `<repo-root>/.claude/settings.local.json` | Gitignored. Personal per-repo. |
| 4 | **Project** | `<cwd>/.claude/settings.json` | Committed. Shared with the team. |
| 5 | **User** | `~/.claude/settings.json` | Global default, lowest precedence. |

`CLAUDE_CONFIG_DIR` relocates the `~/.claude` root; ccstack must read that env var rather
than hardcoding `$HOME/.claude`.

**`settings.local.json` location changed in v2.1.211.** It is now read from and written to the
**git repository root**, resolved through worktrees to the *main checkout*, so one file covers
sessions started in any subdirectory or worktree. It stays in the starting directory in three
cases: (a) outside a git repository, (b) when the repo root *is* your home directory, (c) Agent
SDK sessions. Files written by pre-2.1.211 versions in subdirectories are still read when a
session starts there. **ccstack must resolve the repo root (`git rev-parse --show-toplevel`,
then de-worktree via `git rev-parse --path-format=absolute --git-common-dir`) for local
settings, and should surface any stale subdirectory copies it finds as drift.**

Project settings (`.claude/settings.json`) load only from the **current working directory's**
`.claude/` folder — there is **no parent-directory fallback** for `hooks` or most other keys.
Commands and output styles *do* search cwd and its parents.

`--setting-sources user,project,local` restricts which of tiers 3–5 load at all. `--bare`
skips hooks/plugins/CLAUDE.md entirely; `--safe-mode` (`CLAUDE_CODE_SAFE_MODE=1`) disables all
customization but keeps managed policy.

### 1.2 Managed settings paths, per OS

| OS | File | Drop-in directory | MDM / registry |
|---|---|---|---|
| **macOS** | `/Library/Application Support/ClaudeCode/managed-settings.json` | `/Library/Application Support/ClaudeCode/managed-settings.d/` | managed-preferences domain `com.anthropic.claudecode` |
| Linux / WSL | `/etc/claude-code/managed-settings.json` | `/etc/claude-code/managed-settings.d/` | — |
| Windows | `C:\Program Files\ClaudeCode\managed-settings.json` | `C:\Program Files\ClaudeCode\managed-settings.d\` | `HKLM\SOFTWARE\Policies\ClaudeCode` value `Settings` (REG_SZ/REG_EXPAND_SZ); `HKCU\SOFTWARE\Policies\ClaudeCode` is the lowest-priority policy source |

Legacy `C:\ProgramData\ClaudeCode\managed-settings.json` is **no longer supported** as of
v2.1.75.

**`managed-settings.d/` ordering (systemd convention, quoted from the docs):**

> "`managed-settings.json` is merged first as the base, then all `*.json` files in the drop-in
> directory are sorted alphabetically and merged on top. Later files override earlier ones for
> scalar values, arrays are concatenated and de-duplicated, and objects are deep-merged. Hidden
> files starting with `.` are ignored."

So: base file → `10-telemetry.json` → `20-security.json` → … (byte-wise alphabetical sort of
the filename; skip dotfiles; only `*.json`).

**Server-managed settings do NOT merge with device-managed settings.** Cached server-managed
settings *replace* the device-managed file entirely. Admins must set keys in both places.
`parentSettingsBehavior` (`first-wins` | `merge`, default `first-wins`) controls how SDK
`managedSettings` merge with inherited settings.

**Managed settings parse tolerantly:** an entry failing schema validation is *stripped*, a
warning recorded, and every remaining valid policy still enforced. `/doctor` lists stripped
entries.

**On this machine:** `/Library/Application Support/ClaudeCode/` **does not exist** — no managed
settings and no drop-in directory are present. Verified 2026-07-20. ccstack must treat the
whole managed tier as *optional and absent by default*, and must never create it.

### 1.3 Related non-settings config files (out of scope here, listed for orientation)

`~/.claude.json` is a **separate** global-config store (MCP user servers, per-project state,
`permissionExplainerEnabled`, onboarding flags). It is **not** governed by this schema. Present
on this machine at `/Users/maverick/.claude.json`. Do not conflate the two.

---

## 2. Merge semantics per key type — **critical for ccstack's effective-config engine**

This is the single most load-bearing section for the app. Confidence is stated per rule.

### 2.1 The three merge classes

| Class | Behavior | Confidence |
|---|---|---|
| **Scalar override** | Highest-precedence tier that defines the key wins outright. Default for every key not listed below. | **High** — documented. |
| **Array concat + dedupe** | Values from *all* tiers accumulate into one list, duplicates removed. | **High** for the explicitly-listed keys; **Medium** elsewhere. |
| **Object deep-merge** | Per-sub-key resolution; higher tier wins on leaf conflicts, non-conflicting sub-keys from lower tiers survive. | **High** for the listed keys. |

### 2.2 Keys documented as **array concat + dedupe**

Explicitly named as merging in the official docs / schema descriptions:

- `permissions.allow`, `permissions.deny`, `permissions.ask`
- `allowedHttpHookUrls`
- `httpHookAllowedEnvVars`
- `availableModels`
- `companyAnnouncements`
- `blockedMarketplaces`
- `allowedMcpServers`, `deniedMcpServers`
- `claudeMdExcludes`

> Docs, permissions page: "Permission rules behave differently because they merge across scopes
> rather than override."

### 2.3 Keys documented as **object deep-merge**

- `env`
- `attribution`
- `fileSuggestion`
- `footerLinksRegexes` *(the docs list this under deep-merged objects even though the schema types it as an array — see §10.4)*
- `autoMode` *(with the special `"$defaults"` splice token, v2.1.118+)*

### 2.4 Keys with **documented non-merge / replace** behavior — the traps

| Key | Behavior | Confidence |
|---|---|---|
| `fallbackModel` | **Does NOT merge.** The highest-precedence file that defines it supplies the entire chain. | **High** — explicitly documented. |
| `autoMode.allow` / `.soft_deny` / `.environment` / `.hard_deny` | Each array **REPLACES** the built-in classifier section entirely, unless the literal string `"$defaults"` appears as an entry, which splices built-ins in at that position. | **High** — schema description. |
| `spinnerTipsOverride` | `excludeDefault: true` → only custom tips; else custom merge with built-ins. | **High** |
| `spinnerVerbs` | `mode: "append"` vs `"replace"` selects the behavior explicitly. | **High** |
| `allowedChannelPlugins` | **Replaces** the default Anthropic allowlist when set. `undefined` → default; `[]` → block all. | **High** |
| `strictKnownMarketplaces`, `allowedMcpServers` | `undefined` = no restriction; `[]` = total lockdown. Tri-state, not boolean. | **High** |

### 2.5 Rules ccstack must treat as **inferred, not verified**

Flagging these loudly — do not present them to the user as certainties:

- **`hooks` merge granularity.** Docs state hooks from user, project, local, managed, and
  plugins "all load together". Whether that is (a) concatenation of the per-event matcher
  arrays, or (b) deep-merge with per-event array concat, is **not stated**. Observed behavior is
  consistent with **union of all matcher entries per event across all sources**, with
  **deduplication by handler identity** — the hooks doc confirms dedup: *command hooks dedupe on
  `command` + `args`, HTTP hooks on `url`, other types are not deduped*. **Confidence: Medium.**
  ccstack should compute the effective hook set as a union and label the provenance of each
  matcher entry rather than claiming an authoritative merge order.
- **`enabledPlugins` / `extraKnownMarketplaces` / `pluginConfigs` / `skillOverrides` /
  `modelOverrides`** are all open maps (`additionalProperties`). Deep-merge (per-key override)
  is the only behavior consistent with their intended use (a project adding a plugin without
  erasing the user's set), and `--add-dir` directories are documented as contributing
  *`enabledPlugins` and `extraKnownMarketplaces` keys only*, which implies key-level union.
  **Confidence: Medium-High. Not explicitly documented as deep-merge.**
- **`permissions.additionalDirectories`** — an array; almost certainly concat+dedupe like its
  sibling permission arrays, but not named in the documented merge list. **Confidence: Medium.**
- **`sandbox.*`** — a large nested object; deep-merge is likely but undocumented.
  **Confidence: Low.** ccstack should render sandbox config per-source and decline to compute a
  merged view until this is empirically tested.

### 2.6 `env` specifics

- Values apply to the session **and to every subprocess Claude Code spawns** (hooks, statusline,
  Bash tool).
- Setting a var to `""` overrides a shell export with an empty string, which Claude Code treats
  as **unset** for provider selection. This is a meaningful third state — ccstack's editor must
  distinguish *absent*, `""`, and a value.
- As of **v2.1.195**, identity variables `CLAUDE_CODE_REMOTE` and `CLAUDE_CODE_ACCOUNT_UUID`
  are **ignored** when set in settings.
- `OTEL_*` exporter variables are **stripped** from all subprocesses by Claude Code.
- The schema enumerates ~260 recognized `env` names under `env.properties` (with enums like
  `['0','1']` on many). `env` is nonetheless open — arbitrary names are legal. ccstack should
  offer the known list as autocomplete but never reject an unknown name.

---

## 3. Full top-level key reference (125 keys)

Legend for **Reload**: `live` = watched, applies to the running session · `read-once` = read at
session start, needs the stated action · `startup` = enforced only at process start.
Legend for **Scope**: `all` = any settings tier · `managed` = honored only from managed/policy
settings (setting it in user/project settings is a no-op) · `user+` = user, `--settings`, and
managed only.

### 3.1 Permissions & safety

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `permissions` | object | all | — | Container: `allow` / `deny` / `ask` / `defaultMode` / `disableBypassPermissionsMode` / `disableAutoMode` / `additionalDirectories`. `additionalProperties: false`. See §4. | live | — |
| `autoMode` | object | all (typically managed) | — | Tunes the auto-mode classifier prompt: `allow`, `soft_deny`, `environment`, `hard_deny` (string arrays), `classifyAllShell` (bool, **UNDOCUMENTED** per schema). Arrays REPLACE built-ins unless `"$defaults"` is spliced. | live | `$defaults` 2.1.118+ |
| `useAutoModeDuringPlan` | boolean | all | — | Apply the auto-mode classifier during plan mode to auto-approve read-only calls. No effect unless `defaultMode` allows `auto`. | live | — |
| `disableAutoMode` | `"disable"` | all | — | Top-level twin of `permissions.disableAutoMode`. Removes `auto` from the Shift+Tab cycle; rejects `--permission-mode auto`. | startup | — |
| `allowManagedPermissionRulesOnly` | boolean | **managed** | — | User/project settings may not define allow/ask/deny at all. | startup | — |
| `sandbox` | object | all | — | OS-level sandbox. Sub-keys: `enabled`, `network{allowedDomains, deniedDomains, allowUnixSockets, allowAllUnixSockets, allowLocalBinding, httpProxyPort, socksProxyPort, allowManagedDomainsOnly, allowMachLookup}`, `filesystem`, `ripgrep`, `credentials`, `ignoreViolations`, `excludedCommands`, `autoAllowBashIfSandboxed`, `allowUnsandboxedCommands`, `enableWeakerNetworkIsolation`, `enableWeakerNestedSandbox`, `bwrapPath`, `socatPath`, `failIfUnavailable`, `enabledPlatforms`, `allowAppleEvents`. | live (unverified) | — |
| `skipWebFetchPreflight` | boolean | all | — | Skip the WebFetch blocklist check (restrictive enterprise networks). | live | — |
| `disableSkillShellExecution` | boolean | all (best in managed) | — | Disable `` !`...` `` and ` ```! ` inline shell in skills/commands from user, project, plugin, and additional-directory sources. Bundled + managed skills unaffected. Replaced with `[shell command execution disabled by policy]`. | startup | — |

### 3.2 Hooks

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `hooks` | object | all | — | 30 event keys, each an array of `hookMatcher`. `additionalProperties: false` — an unknown event name is a **schema error**. Full detail in [`hooks.md`](./hooks.md). | **live** | — |
| `disableAllHooks` | boolean | all | — | Disables all hooks **and `statusLine` execution**. When `true` in managed settings, lower tiers cannot override. | live | — |
| `allowManagedHooksOnly` | boolean | **managed** | — | Blocks user, project, and plugin hooks; allows managed + SDK hooks. Exception: plugins force-enabled via `enabledPlugins` may still contribute hooks. | startup | — |
| `allowedHttpHookUrls` | string[] | all | undefined | Allowlist of URL patterns HTTP hooks may target; `*` wildcard. `undefined` = unrestricted, `[]` = block all HTTP hooks. **Arrays merge across sources.** | live | — |
| `httpHookAllowedEnvVars` | string[] | all | undefined | Allowlist of env var names HTTP hooks may interpolate into headers. Effective set = intersection with each hook's own `allowedEnvVars`. `undefined` = no restriction. Merges across sources. | live | — |

> **Note the asymmetry:** `httpHookAllowedEnvVars` undefined means *no restriction on which
> names may be used*, but a hook still needs its own `allowedEnvVars` list — with no
> `allowedEnvVars` on the hook, **no interpolation happens at all**.

### 3.3 Model & inference

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `model` | string | all | account default | Model for the main thread. Alias (`opus`, `sonnet`, `fable`) or full ID. | **read-once → `/model`** | — |
| `fallbackModel` | string[] | all | — | Ordered fallback chain; capped at 3 after dedupe; `"default"` expands to account default. **Does not merge across scopes.** Overridden by `--fallback-model`. | read-once | — |
| `availableModels` | string[] | all | — | Restrict selectable models. **Merged + deduped across levels.** | startup | — |
| `enforceAvailableModels` | boolean | **managed** | — | Extend the `availableModels` allowlist to the *Default* option. Requires non-empty `availableModels`; no-op otherwise. | startup | 2.1.175+ |
| `modelOverrides` | object (map) | all | — | Anthropic model ID → provider-specific ID (Bedrock inference-profile ARN, Vertex version, Foundry deployment). Unknown keys ignored. | startup | — |
| `advisorModel` | string | all | — | Model for the server-side advisor tool. Blocked when outside `availableModels`. Overridden by `--advisor`. | read-once | alias support 2.1.170+ |
| `effortLevel` | enum `low`\|`medium`\|`high`\|`xhigh` | all | model-dependent | Persist adaptive reasoning effort. **`max` and `ultracode` are rejected in the settings file** — session-only via `/effort` or `CLAUDE_CODE_EFFORT_LEVEL`. Defaults: Fable 5 / Opus 4.8 → `high`; Opus 4.7 → `xhigh`; Opus 4.6 / Sonnet 4.6 → `high`. | live | `xhigh` 2.1.111+ |
| `fastMode` | boolean | all | `false` | Faster output at higher per-token cost, no model downgrade. Requires extra usage. `/fast`. | live | Opus 4.8 default since 2.1.154 |
| `fastModePerSessionOptIn` | boolean | all | `false` | Fast mode does not persist across sessions; `/fast` each time. | startup | — |
| `alwaysThinkingEnabled` | boolean | all | — | Extended thinking on by default. Normally written by `/config`. | live | — |
| `agent` | string | all | — | Name of a built-in or custom agent for the **main thread**; applies its system prompt, tool restrictions, and model. Overridden by `--agent`. | read-once | — |
| `autoCompactEnabled` | boolean | all | `true` | Auto-compact near the context limit. Also `DISABLE_AUTO_COMPACT`. | live | — |
| `maxSkillDescriptionChars` | integer | all | `1536` | Per-skill cap on description + when_to_use in the skill listing. Longer text truncated. | startup | — |
| `skillListingBudgetFraction` | number | all | `0.01` | Fraction of the context window reserved for the skill listing. Also `SLASH_COMMAND_TOOL_CHAR_BUDGET` (absolute chars). | startup | — |

### 3.4 Environment & auth

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `env` | object | all | `{}` | Env vars for the session and subprocesses. **Deep-merged.** ~260 documented names; open map. See §2.6. | live (new subprocesses) | — |
| `apiKeyHelper` | string | all | — | Path to a script emitting an auth value. Called after 5 min or on HTTP 401; TTL via `CLAUDE_CODE_API_KEY_HELPER_TTL_MS`. >10s emits a slow-helper warning. Fails hard after 3 attempts (2.1.208+). | live | — |
| `awsAuthRefresh` | string | all | — | Command run when AWS creds expire; output shown to the user, no interactive input. Drives the `/login` refresh option. | live | — |
| `awsCredentialExport` | string | all | — | Command emitting AWS creds as JSON (`{"Credentials":{...}}`); captured **silently**. | live | — |
| `gcpAuthRefresh` | string | all | — | Command run when GCP creds expire. Output shown; 3-minute timeout. | live | — |
| `forceLoginMethod` | enum `claudeai`\|`console` | managed (usually) | — | Force a login method. Enforced on every login path from 2.1.212+; terminal-only before. | startup | — |
| `forceLoginOrgUUID` | string | managed (usually) | — | Pin the org. Enforced on terminal / VS Code / SDK logins; `claude setup-token` and `/install-github-app` enforce only `forceLoginMethod`. Blocks API-key/`apiKeyHelper` sessions. | startup | pin ≥2.1.146 |
| `forceRemoteSettingsRefresh` | boolean | **managed** | — | Block startup until remote managed settings are freshly fetched; **fail-closed** (CLI exits) on fetch failure. | startup | — |
| `policyHelper` | object | **MDM / system managed-settings.json only** | — | `{path (required), timeoutMs, refreshIntervalMs}`. Executable computing managed settings dynamically at startup. `refreshIntervalMs` must be `0` or `≥60000`. | startup + refresh | 2.1.136+ |

### 3.5 Plugins & marketplaces

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `enabledPlugins` | object (map) | all | — | `"<plugin>@<marketplace>"` → `true` \| `string[]` \| absent. Also loaded from `--add-dir` directories. | plugin reload | — |
| `extraKnownMarketplaces` | object (map) | all | — | `<name>` → `{source: …}`. Source variants: `{source:"github", repo, ref?, path?}`, `{source:"git", url (must end `.git`), ref?, path?}`, `{source:"url", url}`, `{source:"npm", package}`, `{source:"hostPattern", hostPattern}`, and others. Default manifest path `.claude-plugin/marketplace.json`. Also loaded from `--add-dir`. | plugin reload | — |
| `pluginConfigs` | object (map) | all | — | Per-plugin `{mcpServers: {<server>: {<key>: string\|number\|bool\|string[]}}, options: {…}}`, keyed `plugin@marketplace`. **Sensitive `userConfig` values go to secure storage, not here.** | plugin reload | — |
| `strictKnownMarketplaces` | array | **managed** | undefined | Allowlist of marketplaces users may add. Exact source matching. `undefined` = unrestricted, `[]` = lockdown. | startup | — |
| `blockedMarketplaces` | array | **managed** | — | Blocklist of exact marketplace sources. Checked **before download**, so blocked sources never touch the filesystem. Merges across sources. | startup | — |
| `pluginSuggestionMarketplaces` | string[] | **managed** | — | Allowlist of marketplaces whose plugins may appear as "suggested for this directory" in `/plugin` Discover. Without it, no marketplace-declared suggestions surface. | startup | — |
| `pluginTrustMessage` | string | **managed** | — | Extra text appended to the plugin trust warning shown before install. | startup | — |
| `strictPluginOnlyCustomization` | boolean \| `("skills"\|"agents"\|"hooks"\|"mcp")[]` | **managed** | — | Block non-plugin customization for the listed surfaces. `true` locks all four; `false` explicit no-op. | startup | — |
| `skippedPlugins` | string[] | all | — | Plugin IDs (`plugin@marketplace`) the user declined when prompted. CLI-managed. | live | — |
| `skippedMarketplaces` | string[] | all | — | Marketplace names the user declined. CLI-managed. | live | — |
| `disableBundledSkills` | boolean | all | — | Removes Claude Code's bundled skills/workflows entirely; built-in commands like `/init` stay typable but hidden from the model. **Plugin, `.claude/skills/`, and `.claude/commands/` skills unaffected.** Also `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS`. | startup | — |
| `skillOverrides` | object (map) | all | — | `<skill-name>` → `on` \| `name-only` \| `user-invocable-only` \| `off`. **Plugin skills are NOT affected.** See §7 — this is the closest thing to a per-skill toggle. | live (unverified) | — |
| `disableWorkflows` | boolean | all | `false` | Disable dynamic workflows + bundled workflow commands. Also `CLAUDE_CODE_DISABLE_WORKFLOWS`. | startup | — |
| `workflowKeywordTriggerEnabled` | boolean | all | `true` | Whether `ultracode` in a prompt triggers a dynamic workflow. | live | 2.1.157+ |

### 3.6 MCP

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `enabledMcpjsonServers` | string[] | all | — | Approved servers from `.mcp.json`. | read-once (new session) | — |
| `disabledMcpjsonServers` | string[] | all | — | Rejected servers from `.mcp.json`. | read-once | — |
| `enableAllProjectMcpServers` | boolean | all | — | Auto-approve every server in the project `.mcp.json`. | read-once | — |
| `allowedMcpServers` | array | **managed** | undefined | Enterprise allowlist. Entry forms: `{serverName}` (pattern `^[a-zA-Z0-9_-]+$`), `{serverCommand: string[]}` (exact argv for stdio), `{serverUrl}` (wildcards, e.g. `https://*.example.com/*`). `undefined` = all allowed, `[]` = none. **Denylist wins on conflict.** Merges. | startup | — |
| `deniedMcpServers` | array | all | — | Same entry forms. Blocks across **all** scopes including enterprise. Takes precedence over the allowlist. Merges from all sources even under `allowManagedMcpServersOnly`. | startup | — |
| `allowManagedMcpServersOnly` | boolean | **managed** | — | Only managed `allowedMcpServers` respected; user/project/local MCP servers ignored. `deniedMcpServers` still merges from everywhere. | startup | — |
| `managedMcpServers` | object[] | **managed, third-party Desktop only** | — | Server configs pushed to all users; transport + connection details + optional `toolPolicy` map. Open shape (`additionalProperties: true`). | startup | — |
| `allowAllClaudeAiMcps` | boolean | **managed** | — | Load claude.ai connectors alongside a deployed `managed-mcp.json` (which otherwise takes exclusive control and suppresses them). | startup | — |
| `disableClaudeAiConnectors` | boolean | all | — | Don't auto-fetch or connect claude.ai MCP connectors. **`true` in ANY settings source wins** (not normal precedence). | startup | 2.1.182+ |

### 3.7 Memory & instructions

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `claudeMd` | string | **managed** | — | CLAUDE.md-style instructions injected as organization-managed memory. Honored only from managed/policy settings. | startup | — |
| `claudeMdExcludes` | string[] | all | — | Globs of CLAUDE.md files to exclude; matched against **absolute paths**. Arrays merge. **Managed policy CLAUDE.md cannot be excluded.** | startup | 2.1.211+ |
| `autoMemoryEnabled` | boolean | all | `true` | Automatic memory saves. Also `CLAUDE_CODE_DISABLE_AUTO_MEMORY`. | live | — |
| `autoMemoryDirectory` | string | all **except checked-in project settings** | `~/.claude/projects/<sanitized-cwd>/memory/` | Custom auto-memory dir; supports `~/`. **Ignored if set in `.claude/settings.json`** for security — but *is* honored from `settings.local.json`. | startup | — |
| `includeGitInstructions` | boolean | all | `true` | Include built-in git commit/PR instructions in the system prompt. Also `CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS`. | read-once | — |
| `outputStyle` | string | all | `default` | `default`, `Explanatory`, `Learning`, or a custom style from `~/.claude/output-styles/` or `.claude/output-styles/`. | **read-once → `/clear`** | — |
| `plansDirectory` | string | all | `~/.claude/plans` | Where plan files are stored. | startup | — |

### 3.8 UI, terminal, and statusline

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `statusLine` | object | all | — | `{type:"command" (const), command, padding?, refreshInterval? (int ≥1, seconds), hideVimModeIndicator?}`. `type`+`command` **required**, `additionalProperties:false`. Script reads session JSON on stdin. **Disabled by `disableAllHooks`.** | live | `refreshInterval` recent |
| `subagentStatusLine` | object | all | — | `{type:"command", command}`, both required. | live | — |
| `theme` | enum \| `custom:<slug>` | all | `"dark"` | `auto`, `dark`, `light`, `dark-daltonized`, `light-daltonized`, `dark-ansi`, `light-ansi`, or `custom:<slug>` / `custom:<plugin>:<slug>` from `~/.claude/themes/`. | live | — |
| `tui` | enum `fullscreen`\|`default` | all | — | Renderer mode; `/tui`. Ignored while screen-reader mode is active. | live | — |
| `viewMode` | enum `default`\|`verbose`\|`focus` | all | — | Transcript view mode; Ctrl+O toggles. | live | — |
| `verbose` | boolean | all | `false` | Full tool output instead of truncated summaries. `--verbose` overrides per-session. | live | 2.1.119+ |
| `editorMode` | enum `normal`\|`vim` | all | `"normal"` | Prompt key bindings. | live | — |
| `axScreenReader` | boolean | all | — | Flat text, no borders/animations; forces the classic renderer. `CLAUDE_AX_SCREEN_READER` and `--ax-screen-reader` take precedence. | startup | 2.1.181+ |
| `prefersReducedMotion` | boolean | all | `false` | Reduce/disable spinners, shimmer, flash. | live | — |
| `syntaxHighlightingDisabled` | boolean | all | — | Disable highlighting in diffs, code blocks, previews. | live | — |
| `autoScrollEnabled` | boolean | all | `true` | Fullscreen: follow output to the bottom. Permission prompts still scroll into view. | live | — |
| `wheelScrollAccelerationEnabled` | boolean | all | — | Fullscreen: accelerate fast wheel scrolls. | live | 2.1.174+ |
| `terminalProgressBarEnabled` | boolean | all | `true` | Progress bar in Windows Terminal / iTerm2. | live | — |
| `showTurnDuration` | boolean | all | `true` | Show "Cooked for 1m 6s" messages. | live | — |
| `showThinkingSummaries` | boolean | all | `false` | Show thinking summaries in Ctrl+O transcript view. Not generated by default in interactive sessions. | live | — |
| `showClearContextOnPlanAccept` | boolean | all | `false` | Offer "clear context" in the plan-approval dialog. | live | — |
| `spinnerTipsEnabled` | boolean | all | `true` | Show tips in the spinner. | live | — |
| `spinnerTipsOverride` | object | all | — | `{tips: string[] (required, minItems 1), excludeDefault?: bool}`. | live | — |
| `spinnerVerbs` | object | all | — | `{verbs: string[] (required, minItems 1), mode?: "append"\|"replace"}`. | live | — |
| `awaySummaryEnabled` | boolean | all | `true` | One-line session recap on returning after a few minutes away. | live | — |
| `preferredNotifChannel` | enum | all | `"auto"` | `auto`, `terminal_bell`, `iterm2`, `iterm2_with_bell`, `kitty`, `ghostty`, `notifications_disabled`. `auto` = desktop notification in iTerm2/Ghostty/Kitty, nothing elsewhere. | live | — |
| `language` | string | all | — | Preferred response language (e.g. `"japanese"`). Also sets dictation language and tab-title generation. | live | — |
| `footerLinksRegexes` | array | **user + `--settings` + managed only** — *ignored in project and local settings* | — | `[{type?:"regex", pattern (req), url (req), label?}]`. `{name}` placeholders filled from named capture groups. | live | 2.1.176+ |
| `prUrlTemplate` | string | all | — | PR badge URL template; placeholders `{host}`, `{owner}`, `{repo}`, `{number}`, `{url}`. Does not affect `#123` autolinks in prose. | live | — |
| `leftArrowOpensAgents` | boolean | all | — | Left arrow on an empty prompt opens the agents view. | live | — |
| `fileSuggestion` | object | all | — | `{type:"command", command}`, both required. Custom `@` autocomplete script. | live | — |
| `respectGitignore` | boolean | all | `true` | `@` file picker respects `.gitignore`. | live | — |
| `defaultShell` | enum `bash`\|`powershell` | all | `bash` | Shell for input-box `!` commands. `powershell` needs `CLAUDE_CODE_USE_POWERSHELL_TOOL=1` and `pwsh` on PATH. | live | — |
| `respondToBashCommands` | boolean | all | `true` | Whether Claude responds after an input-box `!` command. `false` = output added to context silently. | live | 2.1.186+ |
| `voice` | object | all | — | `{enabled?, mode?: "hold"\|"tap", autoSubmit?}`. Written by `/voice`. Requires a Claude.ai account. | live | — |
| `voiceEnabled` | boolean | all | — | **Legacy alias** for `voice.enabled`; prefer the object. | live | — |
| `companyAnnouncements` | string[] | managed (usually) | — | Startup announcements; one chosen at random if several. Merges. | startup | — |

### 3.9 Agents, teams, tasks, worktrees

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `worktree` | object | all | — | `{sparsePaths?: string[], baseRef?: "fresh"\|"head" (default "fresh"), bgIsolation?: "worktree"\|"none" (default "worktree"), symlinkDirectories?: string[]}`. `additionalProperties:false`. `bgIsolation:"worktree"` blocks Edit/Write in the main checkout until `EnterWorktree`. | startup | — |
| `teammateMode` | enum | all | `"in-process"` | `auto` \| `in-process` \| `tmux` \| `iterm2`. Was `auto` before v2.1.179. Agent teams are experimental — gated on `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`. | startup | `iterm2` 2.1.186+ |
| `disableAgentView` | boolean | **managed** | — | Turn off background agents and the agent view: `claude agents`, `--bg`, `/background`, on-demand supervisor. Also `CLAUDE_CODE_DISABLE_AGENT_VIEW`. | startup | — |
| `fileCheckpointingEnabled` | boolean | all | `true` | Snapshot edited files so `/rewind` can restore them. Also `CLAUDE_CODE_DISABLE_FILE_CHECKPOINTING`. | live | — |
| `cleanupPeriodDays` | integer | all | `30` | Retention for sessions, orphaned subagent worktrees, tasks, shell snapshots, backups. **Minimum 1; `0` is rejected with a validation error.** | startup | — |

### 3.10 Remote control, channels, desktop

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `remoteControlAtStartup` | boolean | all | unset | Auto-connect Remote Control per interactive session. `true`/`false`/unset = org default. | startup | 2.1.119+ |
| `disableRemoteControl` | boolean | all | — | Blocks `claude remote-control`, `--remote-control`, auto-start, in-session toggle. | startup | 2.1.128+ |
| `inputNeededNotifEnabled` | boolean | all | `false` | Push notification when a permission prompt / question awaits input (Remote Control connected). | live | 2.1.119+ |
| `agentPushNotifEnabled` | boolean | all | `false` | Allow proactive push notifications to your phone (e.g. long task finished). | live | 2.1.119+ |
| `channelsEnabled` | boolean | **managed** | — | Allow channels org-wide. Blocked on Teams/Enterprise when unset or false. Console+API-key orgs allow by default *unless* managed settings are deployed, in which case this must be `true`. | startup | — |
| `allowedChannelPlugins` | object[] | **managed** | — | `[{marketplace, plugin}]`. **Replaces** the default Anthropic allowlist. `undefined` → default, `[]` → block all. Requires `channelsEnabled: true`. | startup | — |
| `sshConfigs` | object[] | **managed** | — | `[{id (req), name (req), sshHost (req), sshPort?, sshIdentityFile?, startDirectory?}]`. Desktop SSH connections. | startup | — |
| `sshHostAllowlist` | string[] | **managed** | — | Restrict Desktop SSH to approved hosts. Case-insensitive; `*` any host, `*.example.com` matches the apex and subdomains. | startup | — |
| `disableDeepLinkRegistration` | `"disable"` | all (best managed) | — | Don't register the `claude://` protocol handler at startup. | startup | — |

### 3.11 Telemetry & monitoring

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `otelHeadersHelper` | string | all | — | Executable or shell command line emitting OTel headers as a JSON object. Runs at startup and re-runs per `CLAUDE_CODE_OTEL_HEADERS_HELPER_DEBOUNCE_MS`. **Requires `CLAUDE_CODE_ENABLE_TELEMETRY=1`.** | startup + debounce | — |
| `feedbackSurveyRate` | number (0–1) | all | — | Probability the session-quality survey appears when eligible. | startup | — |

> All other telemetry configuration is **env-var-only** (`OTEL_*`, `CLAUDE_CODE_ENABLE_TELEMETRY`,
> `DISABLE_TELEMETRY`, `DO_NOT_TRACK`) and therefore lives under the `env` key, not as top-level
> settings. ccstack's "telemetry" domain view must read from `env`.

### 3.12 Updates, versions, attribution, misc

| Key | Type | Scope | Default | Semantics | Reload | Version |
|---|---|---|---|---|---|---|
| `autoUpdatesChannel` | enum `stable`\|`latest` | all | `"latest"` | `stable` ≈ one week old, skips major-regression versions. `DISABLE_AUTOUPDATER=1` disables background updates; `DISABLE_UPDATES=1` blocks all update paths including manual `claude update`. | startup | `DISABLE_UPDATES` 2.1.118+ |
| `minimumVersion` | string | all | — | Minimum version to stay on; prevents downgrades when switching channels. | startup | — |
| `requiredMinimumVersion` | string | **managed** | — | Below this, Claude Code **exits at startup** (not just a warning). | startup | — |
| `requiredMaximumVersion` | string | **managed** | — | Above this, Claude Code exits at startup with install instructions. | startup | — |
| `attribution` | object | all | — | `{commit?, pr?}` — attribution strings including trailers. **Empty string hides** that attribution. Deep-merged. | live | — |
| `includeCoAuthoredBy` | boolean | all | `true` | **DEPRECATED — use `attribution`.** | live | — |
| `disableArtifact` | boolean | all | — | Disable the Artifact tool. Also `CLAUDE_CODE_DISABLE_ARTIFACT`. | startup | — |
| `skipDangerousModePermissionPrompt` | boolean | all | — | Records that the user accepted the bypass-permissions dialog. **CLI-managed; not intended for hand-editing.** | live | — |
| `skipWorkflowUsageWarning` | boolean | all | — | *Present in the live user settings on this machine but **NOT in the schema**.* See §10.2. | — | — |
| `parentSettingsBehavior` | enum `first-wins`\|`merge` | **admin / managed** | `"first-wins"` | How SDK `managedSettings` merge with inherited settings. | startup | — |
| `wslInheritsWindowsSettings` | boolean | **Windows managed only** | — | WSL reads the Windows policy chain too, Windows winning. Honored only from the HKLM key or `C:\Program Files\ClaudeCode\managed-settings.json`. No effect on native Windows. | startup | — |
| `$schema` | string | all | — | JSON Schema URL for editor autocomplete/validation. Not a behavioral setting. | n/a | — |

### 3.13 Reload-class summary

| Class | Keys | Action to apply |
|---|---|---|
| **read-once → `/model`** | `model` | `/model` |
| **read-once → `/clear`** | `outputStyle` | `/clear` (system prompt rebuild) |
| **read-once → new session** | `enabledMcpjsonServers`, `disabledMcpjsonServers`, `enableAllProjectMcpServers`, `agent`, `fallbackModel`, `advisorModel`, `includeGitInstructions` | restart |
| **startup-only (policy/enforcement)** | all `managed`-scoped keys, `availableModels`, `autoUpdatesChannel`, `*Version`, `cleanupPeriodDays`, `worktree`, `teammateMode`, `axScreenReader`, `plansDirectory` | restart |
| **live (watched)** | `permissions`, **`hooks`**, `env`, `statusLine`, `theme`, `verbose`, and most UI keys | none — the file watcher applies them, and `ConfigChange` hooks fire |

---

## 4. `permissions` in full

### 4.1 Object shape

```jsonc
{
  "permissions": {
    "allow": ["Bash(git add:*)"],          // string[] , uniqueItems
    "ask":   ["Bash(git commit:*)"],       // string[] , uniqueItems
    "deny":  ["Read(*.env)", "Bash(rm:*)"],// string[] , uniqueItems
    "defaultMode": "default",
    "disableBypassPermissionsMode": "disable",  // only legal value
    "disableAutoMode": "disable",               // only legal value
    "additionalDirectories": ["//Users/alice/Documents", "~/projects"]
  }
}
```

`additionalProperties: false` — an unknown sub-key is a schema error.

### 4.2 Evaluation order

> "Rules are evaluated in order: **deny, then ask, then allow**. The first match in that order
> determines the outcome, and **rule specificity doesn't change the order**."

Consequences ccstack must surface in the UI, because they are counter-intuitive:

- A broad `deny` like `Bash(aws *)` blocks even a narrower `allow` like `Bash(aws s3 ls)`.
  **Deny rules cannot carry allowlist exceptions.**
- A matching `ask` rule prompts even when a more specific `allow` also matches.
- A **bare tool name** deny (`Bash`, or `Bash(*)`) *removes the tool from Claude's context
  entirely*. A **scoped** deny (`Bash(rm *)`) leaves the tool visible and blocks matching calls.
  These are materially different outcomes from near-identical-looking rules.
- PreToolUse hooks do **not** bypass deny/ask rules; a hook exiting 2 *does* preempt allow rules.

### 4.3 Rule grammar (`permissionRule` `$def`)

Schema regex:

```
^((Agent|Bash|Cd|Edit|ExitPlanMode|Glob|Grep|KillShell|LSP|Monitor|MultiEdit|NotebookEdit|
   PowerShell|Read|Skill|TaskCreate|TaskGet|TaskList|TaskOutput|TaskStop|TaskUpdate|TodoWrite|
   ToolSearch|WebFetch|WebSearch|Write)(\([^)]+\))?|mcp__.*)$
```

**The regex is stricter than runtime.** It does not admit the documented tool-name globs (`*`,
`mcp__*`) for deny/ask rules. ccstack must validate against *runtime semantics*, not this
regex, and must not reject a rule solely because the schema pattern fails (see §10.3).

**Forms:**

| Form | Meaning |
|---|---|
| `Tool` | All uses of the tool. `Bash(*)` ≡ `Bash`. |
| `Tool(specifier)` | Tool-specific matching, below. |
| `Tool(param:value)` | **deny/ask only.** Matches a top-level scalar input field. `*` wildcard; exact otherwise. An omitted param never matches, so `Agent(model:*)` misses calls leaving `model` unset. Whitespace around `:` ignored. Nested fields are not matchable. |
| `*`, `mcp__*` | **deny/ask only** tool-name globs; must match the *full* tool name. Allow rules accept globs only after a literal `mcp__<server>__` prefix (server segment must be glob-free); an unanchored allow glob is **skipped with a warning**. |

Fields with their own canonicalizing matchers are **excluded** from `param:value` form and
produce a startup warning: `command` (Bash/PowerShell), `file_path` (Read/Edit/Write), `path`
(Grep/Glob), `notebook_path` (NotebookEdit), `url` (WebFetch).

**Bash / PowerShell:**

- `*` matches any sequence *including spaces*, at any position: `Bash(git * main)` matches
  `git push origin main` and `git merge main`.
- **The space before `*` is load-bearing:** `Bash(ls *)` enforces a word boundary and matches
  `ls -la` but **not** `lsof`; `Bash(ls*)` matches both.
- `Bash(ls:*)` ≡ `Bash(ls *)`. The `:*` suffix is recognized **only at the end**; in
  `Bash(git:* push)` the colon is a literal and won't match. The permission dialog writes the
  space form.
- **Compound commands:** separators `&&`, `||`, `;`, `|`, `|&`, `&`, newline. **A rule must
  match every subcommand independently.** Approving a compound saves a separate rule per
  subcommand (up to 5).
- **Process wrappers stripped before matching** (built-in, not configurable): `timeout`, `time`,
  `nice`, `nohup`, `stdbuf`, and bare `xargs` (only when flag-free).
- **Not stripped:** `direnv exec`, `devbox run`, `mise exec`, `npx`, `docker exec` — so
  `Bash(devbox run *)` matches `devbox run rm -rf .`. Write runner+inner-command rules instead.
- **Never auto-approvable by prefix:** `watch`, `setsid`, `ionice`, `flock`, and `find` with
  `-exec`/`-delete`. Exact-match rules only.
- **Built-in read-only set** runs with no prompt in every mode and is **not configurable**:
  `ls`, `cat`, `echo`, `pwd`, `head`, `tail`, `grep`, `find`, `wc`, `which`, `diff`, `stat`,
  `du`, `cd`, and read-only `git` forms. Add an `ask`/`deny` rule to force a prompt.
- PowerShell canonicalizes aliases (`Get-ChildItem` rule matches `gci`, `ls`, `dir`) and matches
  case-insensitively; the AST splits on `|`, `;`, and (PS7+) `&&`/`||`.

**Read / Edit — gitignore semantics with four anchors:**

| Pattern | Anchor | Example → resolves to |
|---|---|---|
| `//path` | filesystem root | `Read(//Users/alice/secrets/**)` |
| `~/path` | home directory | `Read(~/Documents/*.pdf)` |
| `/path` | **the settings source** | see table below |
| `path` / `./path` | current directory | `Read(*.env)` → `<cwd>/*.env` |

> **The `/path` trap:** `/Users/alice/file` is **not** absolute — the single leading slash
> anchors at the settings source. `Read(/secrets/**)` in *user* settings blocks
> `~/.claude/secrets/**`, not your project's. Use `//` or `~/` for cross-project rules.

| Rule defined in | `/path` resolves to |
|---|---|
| `.claude/settings.json` | `<project root>/path` |
| `.claude/settings.local.json` | `<original cwd>/path` — *not* the repo root where the file now lives |
| `~/.claude/settings.json` | `~/.claude/path` |
| `--settings <file>` | `<directory of file>/path` |
| CLI flags, `/permissions`, session rules | `<original cwd>/path` |

**ccstack must render this anchor per rule.** A rule string alone is meaningless without its
source file — this is exactly the "provenance" the effective-config view exists to provide.

Further Read/Edit facts:
- `*` matches within one path segment; `**` crosses directories. Bare filenames match at any
  depth: `Read(.env)` ≡ `Read(**/.env)`.
- `Edit` rules cover **all** file-editing tools. A `Read` **deny** also blocks `Edit` on the
  same path including file creation (2.1.208+); Write and NotebookEdit are *not* covered.
- **2.1.210+:** file checks match only `Edit(path)` and `Read(path)`. `Write(path)`,
  `NotebookEdit(path)`, `Glob(path)` rules are accepted but **never matched**, and emit a
  startup warning. Use `Edit(docs/**)` not `Write(docs/**)`; `Read(docs/**)` not `Glob(docs/**)`.
  A bare `Write` deny (no path) is fine. **ccstack should lint for this and offer the rewrite.**
- Windows paths normalize to POSIX: `C:\Users\alice` → `/c/Users/alice`; use `//c/**/.env`, or
  `//**/.env` across drives.
- "Yes, don't ask again" **escapes** gitignore metacharacters (`[`, `]`, `*`) in generated
  rules (2.1.202+). Hand-written rules are not escaped.
- **Symlinks:** allow rules require *both* the link path and its target to match (else prompt);
  deny rules fire if *either* matches.
- Read/Edit deny rules also cover file commands Claude Code recognizes in Bash (`cat`, `head`,
  `tail`, `sed`) but **not** arbitrary subprocesses (a Python script opening the file). Only the
  sandbox gives OS-level enforcement.

**WebFetch:** `WebFetch(domain:host)`, case-insensitive, trailing `.` stripped from both sides.
`domain:*.example.com` matches subdomains at any depth but **not** the apex.
`domain:*` ≡ bare `WebFetch`. In any position other than a leading `*.` or bare `*`, the
wildcard matches **only between two dots**: `example.*` matches `example.org` but not
`example.evil.com`.

**MCP:** `mcp__puppeteer` (all tools from the server) · `mcp__puppeteer__*` (same) ·
`mcp__puppeteer__puppeteer_navigate` (one tool). Connector tools appear as
`mcp__claude_ai_<server>__<tool>`; if the org set one to `ask`, allow rules **do not apply** —
it prompts in every mode, and is *denied* in `dontAsk`.

**Agent:** `Agent(Explore)`, `Agent(Plan)`, `Agent(my-custom-agent)`. Deny-listing is the
documented way to disable a specific subagent.

**Cd:** `/cd` only — not model-invocable. Bare `Cd` deny disables `/cd`. **Adding any `Cd`
allow rule switches `/cd` to allowlist mode.** Matching is whole-path, not gitignore: `*` = one
segment, `**` = many, trailing `/**` also matches its named root. Deny rules check every
symlink hop.

**Canonical names only.** The transcript label can differ from the canonical tool name (`Stop
Task` is really `TaskStop`). Rules and hook matchers match the canonical name. Deny/ask rules
naming an unknown tool emit a startup warning; names containing `_` or `*` are exempt.

### 4.4 `defaultMode`

| Mode | Meaning |
|---|---|
| `default` | Prompts on first use per tool. Labeled **Manual** in the UI since 2.1.200, which also accepts `manual` as an alias. |
| `acceptEdits` | Auto-accepts file edits and common fs commands (`mkdir`, `touch`, `mv`, `cp`) for paths in the working dir or `additionalDirectories`. |
| `plan` | Reads and read-only shell only; no source edits. |
| `auto` | Auto-approves with background safety checks that the action matches your request. |
| `dontAsk` | Auto-**denies** unless pre-approved via allow rules. `AskUserQuestion`, org-`ask` connector tools, and `requiresUserInteraction` MCP tools are denied even if allowed. |
| `delegate` | **UNDOCUMENTED** (schema-only): coordination-only for agent-team leads. Experimental; needs `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`. |
| `bypassPermissions` | Skips prompts, including writes to `.git`, `.config/git`, `.claude`, `.vscode`, `.idea`, `.husky`, `.cargo`, `.devcontainer`, `.yarn`, `.mvn`. Explicit `ask` rules, org-`ask` connectors, and `requiresUserInteraction` MCP tools still prompt. `rm -rf /` and `rm -rf ~` still prompt as a circuit breaker (2.1.208+ also through `$(…)`, backticks, `<(…)`). |

`--permission-mode` additionally accepts `manual`; note the CLI choice list omits `delegate`.

### 4.5 `additionalDirectories`

Grants **file access only**. Adding a directory here does **not** make it a configuration root.

The exceptions below apply **only** to `--add-dir` / `/add-dir`, **never** to
`permissions.additionalDirectories`:

| Config type | Loaded from `--add-dir`? |
|---|---|
| `.claude/skills/` | Yes, with live reload |
| `.claude/agents/` | Yes |
| `.claude/settings*.json` | **`enabledPlugins` and `extraKnownMarketplaces` keys only** |
| `CLAUDE.md`, `.claude/rules/`, `CLAUDE.local.md` | Only with `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`; `CLAUDE.local.md` also needs the `local` setting source |

This distinction is a real footgun and ccstack should state it explicitly wherever it offers to
add a directory.

---

## 5. Live corpus on this machine

### 5.1 `~/.claude/settings.json` (real, unmodified)

Path: `/Users/maverick/.claude/settings.json`

```json
{
  "env": {
    "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1",
    "CLAUDE_CODE_NO_FLICKER": "1"
  },
  "permissions": { "allow": [], "defaultMode": "auto" },
  "model": "claude-fable-5",
  "hooks": {
    "SubagentStart": [
      { "matcher": "tldraw-offline",
        "hooks": [ { "type": "command",
                     "command": "sh '/Users/maverick/skills/tldraw-offline/inject-server-context.sh' SubagentStart" } ] }
    ]
  },
  "worktree": { "baseRef": "fresh" },
  "enabledPlugins": { "claude-code-setup@claude-plugins-official": true, "…": true },
  "extraKnownMarketplaces": {
    "compound-engineering-plugin": { "source": { "source": "git", "url": "https://github.com/EveryInc/compound-engineering-plugin.git" } },
    "impeccable":       { "source": { "source": "github", "repo": "pbakaus/impeccable" } },
    "marketingskills":  { "source": { "source": "github", "repo": "coreyhaines31/marketingskills" } },
    "shopify-ai-toolkit": { "source": { "source": "github", "repo": "Shopify/shopify-ai-toolkit" } }
  },
  "alwaysThinkingEnabled": false,
  "effortLevel": "high",
  "skipDangerousModePermissionPrompt": true,
  "skipWorkflowUsageWarning": true,
  "verbose": false,
  "remoteControlAtStartup": false,
  "inputNeededNotifEnabled": true,
  "agentPushNotifEnabled": true,
  "voiceEnabled": false
}
```

Notes: 10 enabled plugins across 5 marketplaces; `shopify-ai-toolkit` is a **known marketplace
with no enabled plugin** — a real state ccstack must render without treating it as an error.
`voiceEnabled` is the deprecated alias, not the `voice` object.

### 5.2 Schema drift — `settings.json.caudex-backup`

Path: `/Users/maverick/.claude/settings.json.caudex-backup`. An older shape. Differences worth
noting:

- Key **order differs** and 8 plugins are listed instead of 10, in a different order — proof
  that JSON key order is unstable across writers and that ccstack must not depend on it, but
  also that it *should preserve* it (§8).
- It contains a `PostToolUseFailure` and a `PermissionRequest` hook; both are valid in 2.1.215.
- It uses `"matcher": "*"` on `PostToolUse` — legal, equivalent to omitting the matcher.
- **No trailing newline** at EOF.

### 5.3 Project settings key frequency (harvested)

Scanned `~/code/projects/*/.claude/settings.json` and `settings.local.json` — **11 files, 0
parse failures**. Every file was strict JSON.

| Count | Key |
|---|---|
| 4 | `permissions` (4× `.allow`, 1× `.defaultMode`) |
| 4 | `hooks` (3× `PostToolUse`, 2× `PreToolUse`, 1× each `SessionStart`, `Stop`, `SessionEnd`, `SubagentStop`) |
| 2 | `statusLine` (2× `.type` + `.command`, 1× `.refreshInterval`) |
| 2 | `enabledMcpjsonServers` |
| 1 | `prefersReducedMotion` |
| 1 | `enabledPlugins` |

**Only 6 distinct top-level keys appear across 11 real project files.** The 125-key schema is
overwhelmingly *user-and-managed-tier* surface. ccstack's project-scope editor should lead with
`permissions`, `hooks`, `statusLine`, and MCP enablement, and put the rest behind an "all keys"
affordance.

### 5.4 Managed settings

`/Library/Application Support/ClaudeCode/` **does not exist** on this machine. No
`managed-settings.json`, no `managed-settings.d/`. ccstack must handle absence as the normal
case and must **never create** these paths (they require admin and are a policy surface).

---

## 6. CLI verification performed (all non-mutating)

| Command | Result |
|---|---|
| `claude --version` | `2.1.215 (Claude Code)` |
| `claude --help` | Subcommands: `agents`, `auth`, `auto-mode`, `doctor`, `gateway`, `install`, `mcp`, `plugin\|plugins`, `project`, `setup-token`, `ultrareview`, `update\|upgrade` |
| `claude doctor` | Read-only. Reports install method `native`, path `~/.local/share/claude/versions/2.1.215`, auto-update channel `latest`, "No installation issues found." Per `--help`: *"Reads settings files in the current directory without a trust prompt."* Safe for ccstack to shell out to. |
| `claude config --help` | **No such subcommand.** `claude config` is parsed as a *prompt* and starts an interactive session. |

**Consequence for ccstack: there is no CLI for reading or writing settings.** `claude config`
does not exist in 2.1.215 (the summary sheet's `/config key=value` refers to the in-session
slash command, not a CLI). ccstack owns file I/O directly — there is no supported CLI to
delegate to, and `claude doctor` is the only read-only inspection command available.

> **Warning for the implementation:** never invoke `claude` with an unrecognized subcommand from
> ccstack — it silently becomes a prompt and starts a billed session. Always use an explicit
> known subcommand.

---

## 7. What settings can and cannot toggle

Relevant to the spec's "control first" priority:

| Surface | Native settings toggle? |
|---|---|
| Plugin (per scope) | **Yes** — `enabledPlugins["p@m"] = true/false` |
| Marketplace availability | **Yes** — `extraKnownMarketplaces` |
| Bundled skills (all) | **Yes** — `disableBundledSkills` |
| **Individual non-plugin skill** | **Yes, via `skillOverrides`** — `off` hides it everywhere, `user-invocable-only` hides it from the model but keeps `/name`. **This is a real per-skill toggle and it contradicts `cc-surface-facts.md` §2/§11.** |
| **Individual plugin skill** | **No** — `skillOverrides` explicitly does not affect plugin skills. The handover's "adopt into truth repo or disable the whole plugin" remains correct *for plugin skills only*. |
| Individual subagent | **Yes, via a permission deny rule** — `permissions.deny: ["Agent(name)"]`. Also contradicts the summary's "no enable/disable toggle". |
| Individual hook | **No** — no per-hook enable key. Only `disableAllHooks` (global) or editing/removing the hook entry. |
| MCP server (per scope) | **Yes** — `enabledMcpjsonServers` / `disabledMcpjsonServers` / `deniedMcpServers` |
| Individual workflow | Only wholesale — `disableWorkflows` |

**These two findings (`skillOverrides`, `Agent(...)` deny) materially change the app's control
surface and should be reflected in the spec.**

---

## 8. How ccstack must read and write `settings.json`

### 8.1 Reading

1. **Strict JSON only.** No comments, no trailing commas. The docs never sanction JSON5/JSONC,
   the schema is draft-07, and all 13 real files on this machine parsed with a strict parser
   (`json.load`, 0 failures). **Do not ship a lenient parser** — accepting JSONC would let
   ccstack write files Claude Code then rejects.
2. **`additionalProperties: true` at the top level.** Unknown keys are *legal and expected*.
   Never treat an unrecognized key as invalid, and never drop it.
3. **Nested objects are mostly closed.** `permissions`, `hooks`, `worktree`, `statusLine`,
   `attribution`, `fileSuggestion`, `autoMode`, `voice`, `spinnerVerbs`, `subagentStatusLine`,
   and `policyHelper` all set `additionalProperties: false`. An unknown sub-key here **is** an
   error worth surfacing — but as a warning, not a refusal to load.
4. **Validate as advisory, never as a gate.** The schema lags the binary (§10). A settings file
   that fails validation must still load, render, and be editable.
5. **Read failure mode matters.** Under `-p`/non-TTY, *"settings files that fail validation are
   silently ignored (no error dialog)"*. A malformed project settings file therefore silently
   does nothing in headless runs. ccstack showing a parse error is genuinely new value.
6. Record, per key, the **source file and byte range** so the effective-config view can show
   provenance and jump-to-source.

### 8.2 Writing — the forward-compatibility rule

**Never serialize a full in-memory model back over the file.** That is how ccstack would
silently delete keys from a newer Claude Code than the schema it was built against.

Required write algorithm:

1. Re-read the file and confirm its mtime + hash match what was loaded. On mismatch → conflict,
   re-present, do not clobber. (chokidar is already in the stack for this.)
2. Apply a **minimal targeted mutation** to the parsed document: set/delete only the specific
   paths the user changed. Every untouched key — including ones ccstack does not understand —
   passes through byte-identically where possible.
3. **Preserve key order.** Insert new keys at a stable position (end of the object, or adjacent
   to a sibling in the same domain); never reorder existing keys. The `.caudex-backup`
   comparison shows order is writer-dependent, so gratuitous reordering produces meaningless
   diffs in the user's git history — which the spec's git-based undo relies on.
4. **Preserve formatting:** 2-space indent is the observed convention in every live file. Match
   the file's existing indent width, and preserve presence/absence of the trailing newline (the
   backup file has none).
5. **Atomic write:** write to a temp file **in the same directory** (same filesystem, so
   `rename` is atomic), `fsync`, then `rename` over the target. Never truncate-in-place.
   Preserve the original file mode.
6. **Back up before the first write** of a session per file, into the truth repo, not beside the
   original — ccstack should not litter `~/.claude` with `.bak` files (something already did:
   `settings.json.caudex-backup`).
7. **Never write to the managed tier.** `/Library/Application Support/ClaudeCode/**` is
   admin-owned policy. Render it read-only, always.
8. **Never write `.claude/settings.json` keys that the docs mark ignored there** —
   `autoMemoryDirectory` is ignored in checked-in project settings for security, and
   `footerLinksRegexes` is ignored in project and local settings. Writing them there produces a
   silently dead setting. Warn instead.
9. **Respect the v2.1.211 local-settings location.** Write `settings.local.json` at the
   resolved repo root (de-worktreed), not at cwd.
10. `$schema` should be **offered** on new files (it enables editor validation) but never added
    to an existing file the user didn't ask about.

### 8.3 Effective-config computation

Per key, resolve using its merge class from §2, and carry:

- the winning value + its source file,
- every shadowed value + source (this is the whole point of the inspector),
- for merged arrays: which source contributed each element,
- the merge class used, **and the confidence level** — where §2.5 says "inferred", the UI must
  say so rather than assert a merged result as fact.

Order of application, lowest → highest: user → project → local → CLI args → managed. Within
managed: `managed-settings.json`, then `managed-settings.d/*.json` alphabetically, skipping
dotfiles. Remember server-managed settings *replace* rather than merge with device-managed.

---

## 9. Could NOT verify

Listed explicitly so nobody downstream mistakes these for established facts:

1. **Managed-tier behavior end-to-end.** No managed settings exist on this machine and creating
   them requires admin. All managed-path, `managed-settings.d/` ordering, and MDM claims come
   from documentation only.
2. **Whether `hooks` merges by concatenation or by replacement at the event level.** Inferred
   as a union (§2.5). Needs an empirical test: define the same event in user and project
   settings and observe whether both fire.
3. **`sandbox` merge semantics** across scopes. Undocumented; low confidence.
4. **Live-reload classification for the long tail of UI keys.** Docs give examples
   (`permissions`, `hooks`, credential helpers live-reload; `model`/`outputStyle` do not) but
   there is no exhaustive per-key list. Everything marked `live` outside those named examples is
   a reasonable inference from key semantics, not a documented guarantee.
5. **`skillOverrides` reload behavior.** Marked live because `ConfigChange` has a `skills`
   matcher and SessionStart hooks can request `reloadSkills`, but not directly confirmed.
6. **`permissions.additionalDirectories` merge class.** Presumed concat+dedupe.
7. **Whether `delegate` and `manual` are accepted in `defaultMode` in settings** (as opposed to
   `--permission-mode`). The schema enum includes `delegate` but not `manual`; the CLI flag
   accepts `manual` but not `delegate`. These two lists disagree — see §10.5.
8. **`skipWorkflowUsageWarning`** — present in the live file, absent from the schema (§10.2).
9. No settings file was mutated during this research. All findings are read-only.

---

## 10. Doc-vs-reality discrepancies

### 10.1 `cc-surface-facts.md` §1/§8 says hooks require a new session. **This is wrong for 2.1.215.**

The hooks documentation states hooks load "At startup, live reload" from user, project, and
local settings, that "Settings file changes [are] automatically picked up by file watcher", and
lists `hooks` among the keys that live-reload. The `ConfigChange` hook event exists specifically
to fire on mid-session settings changes.

**Impact on ccstack: the "needs new session" chip must NOT be shown for hook edits made in
settings files.** It still applies to MCP server changes. Getting this wrong would make the app
tell the user something false about its own most-used control. See `hooks.md` §8 for the
nuanced version (plugin hooks and skill/agent frontmatter hooks have different reload rules).

### 10.2 Live keys absent from the schema

`skipWorkflowUsageWarning` is present in `~/.claude/settings.json` and accepted by the running
binary, but is **not** among the schema's 125 properties. Because the top level is
`additionalProperties: true`, this is legal, not an error. **Confirms the forward-compat rule
in §8.2: the schema is a lagging snapshot and ccstack must never delete keys it cannot find in
it.**

### 10.3 The `permissionRule` regex is stricter than the runtime

The schema pattern admits only the 25 enumerated tool names plus `mcp__.*`. The permissions
documentation describes deny/ask rules using bare `*` and `mcp__*` tool-name globs, which the
pattern rejects. It also cannot express `Tool(param:value)` distinctly. Validate against
documented semantics; treat a pattern failure as a **hint**, not a verdict.

### 10.4 `footerLinksRegexes` is typed as an array but documented as deep-merged

The settings doc lists it under "Objects – Deep Merged"; the schema types it `array` of objects.
Arrays cannot deep-merge. Most likely the doc groups it loosely and it actually concatenates.
**Low confidence — ccstack should not compute a merged value for this key**, and it is
user/managed-scope only anyway.

### 10.5 `defaultMode` enum vs `--permission-mode` choices disagree

- Schema `permissions.defaultMode`: `acceptEdits`, `bypassPermissions`, `default`, **`delegate`**,
  `dontAsk`, `plan`, `auto`
- `claude --permission-mode`: `acceptEdits`, `auto`, `bypassPermissions`, **`manual`**, `dontAsk`,
  `plan`

`delegate` is settings-only and marked UNDOCUMENTED in the schema itself. `manual` is a CLI-only
alias for `default` (2.1.200+). ccstack's mode picker should offer the schema's list, label
`delegate` as experimental/undocumented, and accept `manual` on read as a synonym for `default`.

### 10.6 The summary's "arrays merge across scopes, never override" is over-broad

`fallbackModel` is an array that **explicitly does not merge**, and the `autoMode.*` arrays
**replace** built-ins by default. Blanket "arrays merge" would produce a wrong effective config
for both.

### 10.7 The summary's "no native per-skill toggle" and "no per-agent toggle" are both outdated

`skillOverrides` (non-plugin skills) and `permissions.deny: ["Agent(name)"]` provide exactly
these. See §7. This is the finding most likely to change ccstack's build.

### 10.8 `claude config` does not exist

`cc-surface-facts.md` §12 lists `/config key=value` (v2.1.181+) — that is an **in-session slash
command**. There is no `claude config` CLI subcommand in 2.1.215; invoking it starts a session
with `config` as the prompt.

---

## 11. Sources

- JSON Schema: <https://json.schemastore.org/claude-code-settings.json> (redirects to
  `https://www.schemastore.org/...`; **fetch with redirect-following** — a plain fetch returns a
  176-byte redirect stub, not the 190 KB schema)
- <https://code.claude.com/docs/en/settings>
- <https://code.claude.com/docs/en/permissions>
- <https://code.claude.com/docs/en/hooks>
- <https://code.claude.com/docs/en/server-managed-settings>
- <https://code.claude.com/docs/en/authentication>
- Local: `/Users/maverick/.claude/settings.json`,
  `/Users/maverick/.claude/settings.json.caudex-backup`,
  `/Users/maverick/code/projects/*/.claude/settings*.json` (11 files)
- CLI: `claude --version`, `claude --help`, `claude doctor` (all read-only)

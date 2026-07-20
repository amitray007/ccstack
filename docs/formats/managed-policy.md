# Managed policy — Format Reference

> **Claude Code `2.1.215`** · researched 2026-07-20 · official docs cross-checked against the
> 2.1.215 Mach-O binary (`strings -a`). Everything read-only.
>
> **`/Library/Application Support/ClaudeCode/` does not exist on this machine.** Re-verified
> 2026-07-20, alongside `/etc/claude-code/` and `managed-settings.d/`. **No managed policy is in
> force here.** Every behavioral claim in this document is documentation + binary-string
> verified, and **none of it was observed running.** That is stated once here and repeated in §9
> rather than hedged on every line.

**The hard rule, up front: managed settings are READ-ONLY to ccstack.** ccstack must never
create, write, or delete any managed path, and the UI must show clearly when a value is locked
by policy and cannot be changed. §5 is the full specification.

---

## 1. The managed tier — five delivery mechanisms

Managed settings occupy **the highest tier of the settings hierarchy. No other level can
override them, including command line arguments.** All five mechanisms use the same JSON shape.

| # | Mechanism | Where | Delivery |
|---|---|---|---|
| 1 | **`policyHelper`** | A script named in any admin-controlled managed source | **Preempts all others** — §3 |
| 2 | **Server-managed settings** | claude.ai admin console → fetched at auth | Teams/Enterprise; cached at `~/.claude/remote-settings.json` |
| 3 | **MDM / OS policy** | macOS managed-preferences domain; Windows registry | Jamf, Kandji, Intune, Group Policy |
| 4 | **File-based `managed-settings.json`** | System directories, §2 | Any admin-privileged process |
| 5 | **Drop-in `managed-settings.d/`** | Beside the file above, §2.2 | Independent policy fragments |

### 1.1 Precedence *within* the managed tier — sources do NOT merge

This is the detail most likely to be implemented wrong:

1. A configured **`policyHelper`** preempts every other managed source. Its output becomes **the
   only managed configuration for the run.**
2. Otherwise, Claude Code uses **the first source that delivers a non-empty configuration**:
   **server-managed settings are checked first, then endpoint-managed settings.**
3. **Sources do not merge.** *"if server-managed settings deliver any keys at all, other
   endpoint-managed settings are ignored. If server-managed settings deliver nothing,
   endpoint-managed settings apply."*

> **Consequence:** an admin who sets key A on the server and key B in an MDM plist gets **only
> key A**. This contradicts the intuition — reinforced by the drop-in directory's merge behavior
> and by the deep-merge semantics everywhere else in the config surface — that managed sources
> accumulate. **ccstack must render the managed tier as "one winning source", not a merged
> stack**, and must name which source won.

`settings.md` §1.2 states this as *"Cached server-managed settings replace the device-managed
file entirely."* Same rule, and it is correct.

### 1.2 Cross-source lock keys — the exception

A small set of **cross-source lock keys**, such as the sandbox allowlist locks, is honored when
**any** admin-controlled managed source sets them. The user-writable **HKCU registry tier is
excluded**. When a `policyHelper` is configured, **its output is the only source these checks
read**.

`forceRemoteSettingsRefresh` is explicitly documented as another such exception (**2.1.191+**):
*"it is honored when set in any admin-controlled managed source even if a cached server-managed
payload is also present."*

**ccstack cannot enumerate the full cross-source lock set** — the docs say "such as", not "the
following". Recorded as a known gap (§9).

---

## 2. File paths, per OS

| OS | `managed-settings.json` | Drop-in directory | `managed-mcp.json` |
|---|---|---|---|
| **macOS** | `/Library/Application Support/ClaudeCode/managed-settings.json` | `/Library/Application Support/ClaudeCode/managed-settings.d/` | `/Library/Application Support/ClaudeCode/managed-mcp.json` |
| **Linux / WSL** | `/etc/claude-code/managed-settings.json` | `/etc/claude-code/managed-settings.d/` | `/etc/claude-code/managed-mcp.json` |
| **Windows** | `C:\Program Files\ClaudeCode\managed-settings.json` | `C:\Program Files\ClaudeCode\managed-settings.d\` | `C:\Program Files\ClaudeCode\managed-mcp.json` |

All three root paths confirmed in the 2.1.215 binary: `/Library/Application Support/ClaudeCode`,
`/etc/claude-code`, `Program Files\ClaudeCode`. Filename strings confirmed:
`managed-settings.json` ×28, `managed-settings.d` ×16, `managed-mcp.json` ×7.

> **Legacy Windows path `C:\ProgramData\ClaudeCode\managed-settings.json` is NO LONGER SUPPORTED
> as of v2.1.75.** ccstack should detect a file there and report it as **inert** — an admin who
> deployed it before 2.1.75 has policy they believe is enforced and is not. This is a genuine
> drift-detection win and costs one `stat`.

### 2.1 MDM / registry sources

| OS | Source | Notes |
|---|---|---|
| **macOS** | Managed-preferences domain **`com.anthropic.claudecode`** | Confirmed in binary. Plist top-level keys mirror `managed-settings.json`; nested settings are dictionaries, arrays are plist arrays. |
| **Windows** | `HKLM\SOFTWARE\Policies\ClaudeCode`, value `Settings` (REG_SZ / REG_EXPAND_SZ) containing JSON | Admin-controlled |
| **Windows (user)** | `HKCU\SOFTWARE\Policies\ClaudeCode` | **Lowest policy priority**; used only when no admin-level source exists. **Excluded from cross-source lock checks** (§1.2) |
| **WSL** | Reads `/etc/claude-code` — plus the Windows policy chain when `wslInheritsWindowsSettings` is `true` in HKLM or `C:\Program Files\ClaudeCode\managed-settings.json` | 19 binary refs |

**The `HKCU` tier is a policy source a non-admin user can write.** It is deliberately excluded
from lock-key checks. On Windows, ccstack must render an HKCU-sourced value as **"policy
(user-writable, lowest priority)"** and never as an enforced lock — treating it as enforcement
would be a security misrepresentation.

### 2.2 `managed-settings.d/` ordering — systemd convention

> Docs verbatim: *"`managed-settings.json` is merged first as the base, then all `*.json` files
> in the drop-in directory are sorted alphabetically and merged on top. Later files override
> earlier ones for scalar values, arrays are concatenated and de-duplicated, and objects are
> deep-merged. Hidden files starting with `.` are ignored."*

Algorithm for ccstack:

1. Read `managed-settings.json` as the base (absent = empty object).
2. List `managed-settings.d/*.json`; **skip dotfiles**; **skip non-`.json`**.
3. Sort filenames **alphabetically** (byte-wise).
4. Merge in order: scalars override, arrays concat+dedupe, objects deep-merge.

Numeric prefixes control order by convention: `10-telemetry.json` → `20-security.json`.

**Note the asymmetry with §1.1.** Within the file-based mechanism, fragments **do** merge.
Across mechanisms, they **do not**. Both rules are correct; conflating them is the trap.

---

## 3. `policyHelper` — the preemptive source

**21 binary refs.** A script whose output becomes the managed configuration.

Binary strings recovered — these are the operative facts and are more precise than the public
docs:

```
policyHelper ignored: delivered via non-admin source '…'
policyHelper failed: …
policyHelper applied (keys: …)
policyHelper stderr: …
runFastPathPolicyHelper
```

Three things follow:

1. **It self-guards on delivery source.** A `policyHelper` declared in a non-admin source is
   **ignored**, with that exact message. So `policyHelper` cannot be used as a privilege
   escalation from user settings.
2. **Failure is observable** (`policyHelper failed:`), and applied keys are logged
   (`policyHelper applied (keys: …)`). **The failure mode is not documented publicly** — whether
   a failing helper falls back to other managed sources or leaves the run unmanaged is
   **unverified** (§9).
3. **It is one of the settings restricted to OS-level policy delivery** and is explicitly **not
   honored through server-managed settings** — alongside `wslInheritsWindowsSettings`.

When configured, it preempts everything else in the managed tier, **including the cross-source
lock keys and `forceRemoteSettingsRefresh`**.

---

## 4. What is enforceable, and how

### 4.1 Managed-only keys — inert anywhere else

Full table with binary occurrence counts in **`permissions.md` §4**, not duplicated here. The
list: `allowManagedPermissionRulesOnly`, `allowManagedHooksOnly`, `allowManagedMcpServersOnly`,
`sandbox.filesystem.allowManagedReadPathsOnly`, `sandbox.network.allowManagedDomainsOnly`,
`strictKnownMarketplaces`, `blockedMarketplaces`, `strictPluginOnlyCustomization`,
`disableSideloadFlags`, `allowAllClaudeAiMcps`, `forceRemoteSettingsRefresh`,
`allowedChannelPlugins`, `channelsEnabled`, `pluginTrustMessage`, `policyHelper`,
`wslInheritsWindowsSettings`.

**Everything else may go in managed settings and takes the highest precedence.** *"Any setting
not on that list can still be placed in managed settings."* So "which keys are lockable" has a
two-part answer:

- **Any key** can be *set* by policy and wins the scalar precedence contest.
- **Only the `allowManaged*Only` / `strict*` keys** perform actual **subtraction** — discarding
  lower-scope contributions entirely. That distinction is the whole enforcement story, because
  §4.2 shows precedence alone does not enforce.

### 4.2 Precedence does NOT enforce for merging keys — the central trap

| Key class | Managed value behavior |
|---|---|
| **Scalars** (`sandbox.enabled`, `disableAutoMode`, `model`) | Managed value wins; local values ignored. **Genuinely enforced.** |
| **Arrays that merge** (`permissions.allow`, `sandbox.filesystem.allowWrite`, `sandbox.excludedCommands`, `allowedMcpServers`, `allowedDomains`) | **Entries from every scope concat.** A developer **can append entries that widen the policy.** |
| **Arrays with an `allowManaged*Only` lock set** | Only the managed entries survive. **Genuinely enforced.** |

> Docs verbatim (sandboxing page): *"For array keys such as `excludedCommands` and `allowRead`,
> Claude Code merges entries from every scope, so a developer can append entries that widen the
> policy."*

**And `excludedCommands` has no lock at all:** *"`excludedCommands` has no equivalent
managed-only lockdown, so a developer can always append entries that run additional commands
outside the sandbox. Keep the managed list narrow."*

**ccstack must render "locked" as a per-key computed property, never as a tier badge.** A key
sourced from managed settings is *not necessarily* enforced. The three states are distinct:

| State | Meaning |
|---|---|
| **Locked** | Scalar from managed settings, **or** array with its `allowManaged*Only` lock set |
| **Policy baseline** | Array from managed settings **without** a lock — lower scopes may append |
| **Unmanaged** | No managed contribution |

Showing a padlock on a "policy baseline" key would be a **security misrepresentation** — it tells
the user a boundary is enforced when a project file can widen it.

### 4.3 Deny still beats managed allow

Carried from `permissions.md` §2.2 because it belongs in both places: a **user-scope `deny`
blocks a managed-scope `allow`**. Deny/ask/allow ordering is evaluated over the merged rule set
and is **not tier-aware**. An admin cannot force-*enable* a tool a user has denied; admins narrow
by discarding user rules (`allowManagedPermissionRulesOnly`), not by out-ranking them.

### 4.4 Keys that are policy-relevant but work from any scope

| Key | Note |
|---|---|
| `permissions.disableBypassPermissionsMode` | *"typically placed in managed settings… but it works from any scope. A user can set it in their own settings to lock themselves out of bypass mode."* Only legal value: `"disable"` |
| `permissions.disableAutoMode` | Same shape |
| `disableRemoteControl` | 13 refs. Per-device. Org-wide control is an Owner toggle in the admin console |
| `requiredMinimumVersion` / `requiredMaximumVersion` | 5 / 10 refs. **Fail open by design** — an invalid value is stripped rather than enforced, so a bad policy push cannot prevent startup |
| `forceLoginOrgUUID` | 13 refs. Invalid → **no organization permitted to log in** |
| `availableModels` / `enforceAvailableModels` | 41 / 12 refs. Invalid → empty allowlist / treated as `true` (2.1.175+) |
| `disableClaudeAiConnectors` | 9 refs. Turns off all claude.ai connectors |

---

## 5. `managed-mcp.json`

A **standalone file**, not a settings key. **Cannot be delivered through server-managed
settings** — it needs a system path and admin privileges.

### 5.1 Exclusive control

**If `managed-mcp.json` is deployed, Claude Code loads only the servers that file defines.**
Users cannot add, modify, or use any other MCP server, **including plugin-provided servers**. It
also **suppresses claude.ai connectors** unless `allowAllClaudeAiMcps` is set (2.1.149+).

Same format as a project `.mcp.json`:

```json
{ "mcpServers": {
    "github": { "type": "http", "url": "https://api.githubcopilot.com/mcp/" },
    "company-internal": { "type": "stdio", "command": "/usr/local/bin/company-mcp-server",
                          "args": ["--config", "/etc/company/mcp-config.json"] } } }
```

**Disable MCP entirely:** `{ "mcpServers": {} }`. An **empty map is meaningfully different from
an absent file** — ccstack must never "clean up" an empty `mcpServers` object.

**Credential warning:** any user on the machine can read this file. Never put API keys in `env`
blocks — use `${VAR}` expansion, OAuth/per-user headers, or `headersHelper`.

### 5.2 `allowedMcpServers` / `deniedMcpServers`

Settings keys (35 / 27 binary refs), not part of `managed-mcp.json`. Each entry is an object
with exactly one key:

| Key | Matches | Notes |
|---|---|---|
| `serverUrl` | Remote URL, exact or `*` wildcards anywhere including the scheme | Host match case-insensitive, trailing FQDN dot ignored; **paths stay case-sensitive** |
| `serverCommand` | The **exact** command and args, in order | `["npx","-y","server"]` ≠ `["npx","server"]` ≠ `["npx","-y","server","--flag"]` |
| `serverName` | User-assigned label, **exact only, no wildcards** | **Not a security control** — see below |

> **Docs verbatim:** *"A `serverName` entry, in either list, is not a security control. The name
> is the label a user assigns… so a user can call any server `github`."*

**Validation differs between the lists:** in `deniedMcpServers`, `serverName` accepts any
non-empty string (2.1.182+), so claude.ai connectors can be blocked by display name. In
`allowedMcpServers`, `serverName` is limited to letters, numbers, hyphens, underscores.

**Tri-state, not boolean:**

| | Unset | `[]` | Populated |
|---|---|---|---|
| `allowedMcpServers` | All allowed | **No servers allowed** | Only matching allowed |
| `deniedMcpServers` | None blocked | **None blocked** | Matching blocked |

`allowedMcpServers: []` is total lockdown; `deniedMcpServers: []` is a no-op. **ccstack must
distinguish absent from empty in the editor and never collapse one into the other.**

**Evaluation order:** (1) merge all lists from every source — with `allowManagedMcpServersOnly`,
only the managed allowlist is kept, but **the denylist always merges from every source**;
(2) check the denylist — **nothing overrides a denylist match**; (3) check the allowlist.

**Type-conditional allowlist matching** — the subtle part:

| Server type | Allowed when |
|---|---|
| Remote (HTTP/SSE) | Matches a `serverUrl` entry. A `serverName` match counts **only when the allowlist contains no `serverUrl` entries** |
| Stdio | Matches a `serverCommand` entry. A `serverName` match counts **only when the allowlist contains no `serverCommand` entries** |

So adding the *first* `serverUrl` entry silently invalidates every `serverName` entry for remote
servers. **ccstack must warn when an allowlist contains `serverName` entries that can never
match** because a stricter entry type is present for that transport.

**`${VAR}` expansion applies to policy entries too.** Both the policy entry and the server's
configured value expand before matching — *"a `serverCommand` or `serverUrl` policy entry that
references a variable expands to whatever value a user sets. Use literal URLs and commands for
entries you rely on for enforcement."* `serverName` never expands. **A lint worth building.**

---

## 6. Server-managed settings specifics

### 6.1 Fetch, cache, and the unenforced window

Fetched at startup, polled **hourly** during active sessions. Cache:
**`~/.claude/remote-settings.json`** (2 binary refs).

- **First launch, no cache:** fetch is asynchronous; **there is a brief window before settings
  load where restrictions are not enforced.** Fetch failure → continues without managed settings.
- **Subsequent launches:** cached settings apply immediately (with the exception below), fresh
  fetch in the background, cache persists through network failures.

**`forceRemoteSettingsRefresh: true`** closes the window: startup **blocks** until a fresh fetch
succeeds, and the CLI **exits** if it fails. Self-perpetuating — once delivered, it is cached so
later startups enforce it before the first fetch. **2.1.139+**: `claude auth` subcommands are
exempt, so users can re-authenticate when expired credentials caused the failure.

### 6.2 Withheld environment variables — 2.1.198+

Three categories are **withheld from the cached `env` block until the server confirms the payload
for the session**, so a cached proxy/CA/endpoint/credential cannot redirect or intercept the
fetch that confirms the payload:

1. **Proxy and TLS**: `HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`, `CLAUDE_CODE_CLIENT_CERT`,
   `CLAUDE_CODE_CLIENT_KEY`
2. **API routing / provider selection**: `ANTHROPIC_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`,
   `CLAUDE_CODE_USE_VERTEX`, `ANTHROPIC_BEDROCK_BASE_URL`, …
3. **Auth credentials**: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`

Every other `env` key (telemetry, OTEL) applies at startup as before. **Applies only to the
server-fetched cache** — endpoint-managed settings are unaffected.

### 6.3 Security approval dialogs

Certain delivered settings require **explicit user approval** before being applied:

- Settings that execute **shell commands**
- **Custom environment variables** not in the known-safe allowlist
- **Any hook definition**
- **Managed `claudeMd` content**

If a user rejects, **Claude Code exits**. **2.1.211+**: if an interactive session cannot show the
dialog, the delivered settings are not applied and the last-approved settings are kept.

**Non-interactive runs** (`claude -p`, Agent SDK) cannot show the dialog: settings are applied
**for that run only**, not recorded as approved, not written to cache. Before **2.1.207** a
non-interactive run saved them as approved, so later interactive sessions never showed the
dialog — a real historical gap.

### 6.4 Platform availability — where policy silently does not apply

Server-managed settings require a direct connection to `api.anthropic.com` **and** an
organization OAuth login or directly configured API key. **Keys returned by an `apiKeyHelper`
script do not trigger the fetch.**

**Not available on:** Amazon Bedrock, Google Cloud's Agent Platform, Microsoft Foundry, Claude
Platform on AWS, custom `ANTHROPIC_BASE_URL` / third-party LLM gateways.

> **Exporting a `CLAUDE_CODE_USE_*` variable or a non-default `ANTHROPIC_BASE_URL` in your shell
> makes Claude Code skip the settings fetch entirely.** You cannot clear the export with a
> server-managed `env` block — the block arrives through the fetch the export prevents. An
> endpoint-managed `env` block does not restore it either, because eligibility is checked before
> managed `env` blocks apply. The fixes are: remove the export, or set the variable to `""` in
> **user** settings (which applies before the eligibility check).

**This is a bypass a user can perform with one shell export, and ccstack can detect it.** If
`~/.claude/settings.json` or the environment carries a provider override while
`remote-settings.json` exists, server-managed policy is not being enforced. Worth a security
summary line.

### 6.5 Invalid entries parse tolerantly — 2.1.169+

A managed entry failing schema validation is **stripped**, a warning recorded, and **every
remaining valid policy still enforced.** *"A single typo cannot disable the rest of your
organization's policy."* Consistent across all three delivery mechanisms.

**Security-enforcement fields fail CLOSED instead of being stripped:**

| Field | When present but invalid |
|---|---|
| `allowedMcpServers` | Enforced as an **empty allowlist** — no MCP servers admitted. An individual invalid entry is stripped and the valid subset enforced |
| `allowManagedMcpServersOnly` | Treated as **`true`** |
| `availableModels` | **2.1.175+** — empty allowlist; only the Default model available |
| `enforceAvailableModels` | **2.1.175+** — treated as **`true`** |
| `forceLoginOrgUUID` | **No organization permitted to log in** |
| `deniedMcpServers` | Individual invalid entry stripped, valid subset enforced. A **wholly** invalid value is **dropped** with a warning, since denying every server would block servers the policy never named |
| `sandbox.credentials` | **2.1.191+** — invalid `files`/`envVars` entry stripped; a wholly invalid `credentials` value dropped while the rest of `sandbox` still applies |

**`requiredMinimumVersion` / `requiredMaximumVersion` fail OPEN by design** — an invalid value is
stripped rather than enforced, so a bad policy push cannot prevent Claude Code from starting.

**Server-managed adds:** the cache stores the **salvaged** payload; the raw invalid payload is
never persisted. When nothing can be salvaged, the last-accepted cached settings are kept and a
fatal error recorded. The security approval dialog evaluates the **salvaged** payload, so a
stripped entry is never presented for approval and never executes.

Validation errors surface in three places: a startup dialog (interactive), stderr (`-p`), and
**`claude doctor`** — which lists each invalid entry with its source and field. **`claude doctor`
is the only read-only CLI oracle for managed policy** and ccstack may shell out to it
(`settings.md` §6 confirms it is safe and non-mutating).

### 6.6 Managed policy is a client-side control, not a security boundary

> **Docs verbatim:** *"they operate as a client-side control, not a security boundary. On
> unmanaged devices, a user doesn't need admin or sudo access to bypass them."*

| Scenario | Behavior |
|---|---|
| User edits the cached settings file | Tampered file applies at startup; correct settings restore on next fetch |
| User deletes the cache | First-launch behavior — brief unenforced window |
| User runs a modified binary | Any client-side control is bypassable |
| User runs an older version | Versions predating server-managed settings never fetch them |
| API unavailable | Cached settings apply, else unenforced (unless `forceRemoteSettingsRefresh`) |
| User authenticates with another org | Settings not delivered |
| User configures a third-party provider | **Bypassed** — §6.4 |
| Traffic intercepted / TLS validation disabled | Delivered settings can be altered |

**ccstack must never present managed policy as a guarantee.** The honest framing is
*"policy delivered by your organization"*, with the enforcement caveats one click away.
`ConfigChange` hooks are the documented way to detect runtime configuration changes.

`parentSettingsBehavior` (`first-wins` | `merge`, default `first-wins`; 3 binary refs) controls
how SDK `managedSettings` merge with inherited settings. Embedding hosts can supply additional
managed policy via the SDK `managedSettings` option, **including permission allow rules** unless
the admin sets the `allowManaged*Only` locks.

---

## 7. Live state on this machine

| Path | Status |
|---|---|
| `/Library/Application Support/ClaudeCode/` | **Does not exist** |
| `/Library/Application Support/ClaudeCode/managed-settings.d/` | **Does not exist** |
| `/etc/claude-code/` | **Does not exist** |
| `~/.claude/remote-settings.json` | **Not present** |

Verified 2026-07-20 by direct `ls`. **No managed policy of any kind is in force.** ccstack must
handle absence as **the normal case**, not an error or an incomplete-setup state.

---

## 8. ccstack read/write guidance

### 8.1 Reading

1. **Probe all three OS paths** (only the current platform's matters, but detecting a stale
   file on the wrong platform is free drift detection).
2. **Detect the legacy Windows path** `C:\ProgramData\ClaudeCode\managed-settings.json` and
   report it **inert** (§2, unsupported since 2.1.75).
3. **Enumerate `managed-settings.d/`** per §2.2: `*.json` only, skip dotfiles, byte-wise
   alphabetical, merge scalars-override / arrays-concat+dedupe / objects-deep-merge.
4. **Read `~/.claude/remote-settings.json`** if present — it is the salvaged server payload.
   Read-only.
5. **Read macOS managed preferences** for `com.anthropic.claudecode`
   (`defaults read com.anthropic.claudecode`, or the CFPreferences API). Read-only.
6. **Shell out to `claude doctor`** to list stripped invalid entries with source and field.
   Confirmed read-only. It is the only managed-policy oracle available.
7. **Detect the provider-override bypass** (§6.4) and surface it.

### 8.2 Presenting

Every managed-sourced value must carry:

- **Which mechanism delivered it** — server / MDM plist / registry (HKLM or **HKCU**) / file /
  drop-in fragment (name the fragment) / `policyHelper`. Use Claude Code's own provenance token
  `policySettings` (150 binary refs) so ccstack matches `/hooks` and `/doctor`.
- **Which managed source WON** (§1.1) — and, when another managed source was present but
  ignored, say so explicitly. A silently-ignored MDM plist is exactly the drift ccstack exists
  to find.
- **The lock state, computed per key** (§4.2): **Locked** / **Policy baseline** / **Unmanaged**.
  Never a blanket tier padlock.
- **Stripped-entry warnings** from `claude doctor`.

### 8.3 Writing — the hard rule

| # | Rule |
|---|---|
| 1 | **Never create any managed path.** Not `/Library/Application Support/ClaudeCode/`, not `/etc/claude-code/`, not `managed-settings.d/`, not `managed-mcp.json`. Creating one **fabricates organizational policy** on a machine that has none. |
| 2 | **Never write to a managed path that exists**, in any scope, for any reason, including "fixing" an invalid entry `claude doctor` reported. |
| 3 | **Never write `~/.claude/remote-settings.json`.** It is a server-owned cache; the docs describe editing it as a **tamper** scenario (§6.6). |
| 4 | **Never write macOS managed preferences or the Windows registry policy keys.** |
| 5 | **Never offer a "request an exception" or "override policy" affordance.** If a value is locked, the UI path is to the admin, not to a workaround. |
| 6 | **Never suggest a provider override, an `apiKeyHelper`, or an older binary as a way to make a setting editable.** These are documented bypasses (§6.4, §6.6); surfacing them as remedies turns ccstack into a policy-evasion tool. |
| 7 | **Never render a managed array key as locked** unless its `allowManaged*Only` lock is set (§4.2). |
| 8 | **When a user edits a key that managed policy also sets, show the managed value and its source before the edit**, and state whether the edit will win, be ignored, or merely append. |
| 9 | **Never collapse `allowedMcpServers: []` to absent**, or vice versa (§5.2). |
| 10 | **Never present managed policy as an enforcement guarantee** (§6.6). |

### 8.4 The one legitimate write path

If ccstack ever needs to *help produce* a managed policy file — a plausible feature for an
admin — it must **write to a staging path the user chooses** (e.g. `~/Desktop/`) and print the
`sudo` command for the admin to run themselves. **ccstack must never elevate, never invoke
`sudo`, and never write the destination itself.** A generated file and an installed policy are
different artifacts, and only the second requires trust ccstack should not hold.

---

## 9. Could NOT verify

| Claim | Status |
|---|---|
| **Every behavioral claim in this document** | **Not observed.** No managed settings exist on this machine (§7). All of it is documentation + binary-string verified. Nothing here was seen executing. |
| The full set of **cross-source lock keys** | **Unenumerable.** Docs say *"a small set… such as the sandbox allowlist locks"* — no complete list published. ccstack cannot compute lock state exhaustively for keys outside the known `allowManaged*Only` / `strict*` set. |
| `policyHelper` failure semantics | **Unverified.** Binary shows `policyHelper failed:` but whether a failing helper falls back to other managed sources or leaves the run unmanaged is undocumented. Given it *"preempts every other managed source"*, fail-closed is plausible — **do not assume it.** |
| `policyHelper` invocation contract | **Unverified.** Arguments, stdin, expected stdout format, timeout not documented. `runFastPathPolicyHelper` suggests a fast path exists; its trigger is unknown. |
| `managed-settings.d/` **sort collation** | Docs say "alphabetically"; byte-wise is assumed. Behavior for case-mixed or non-ASCII filenames **untested**. Numeric prefixes sidestep it. |
| MDM plist → JSON **coercion edge cases** | Documented generally ("nested settings as dictionaries, arrays as plist arrays"). Type coercion for numbers/booleans **not verified**. |
| Whether `claude doctor` reports the **winning managed source** | **Unverified** — not run against a managed configuration, since none exists. ccstack should not depend on it until confirmed on a managed machine. |
| Server-managed delivery end-to-end | **Not testable** — requires a Teams/Enterprise org and Owner role. |

---

## 10. Summary for ccstack

**Three facts drive the design:**

1. **The managed tier is one winning source, not a merged stack** (§1.1) — except inside
   `managed-settings.d/`, where fragments do merge (§2.2). Getting these backwards produces a
   wrong effective-config for every managed deployment.
2. **Precedence is not enforcement** (§4.2). Managed scalars are locked; managed arrays are a
   baseline a developer can widen, unless an `allowManaged*Only` key says otherwise — and
   `excludedCommands` has no such key at all. Lock state is per key, computed.
3. **Managed policy is READ-ONLY, absolutely** (§8.3). On this machine it is also **absent**, so
   the managed screen's first-run state is empty. That state should say *"no organizational
   policy is in force on this machine"* — which is accurate, useful, and the opposite of an
   error.

---

## 11. Sources

- `https://code.claude.com/docs/en/server-managed-settings.md` — full page retrieved
- `https://code.claude.com/docs/en/managed-mcp.md` — full page retrieved
- `https://code.claude.com/docs/en/permissions.md` — managed-only settings table, precedence
- `https://code.claude.com/docs/en/settings.md` — settings files, precedence, invalid entries
- `https://code.claude.com/docs/en/sandboxing.md` — managed sandbox enforcement, the
  `excludedCommands` gap
- Binary `strings -a /Users/maverick/.local/share/claude/versions/2.1.215` — all managed paths,
  `com.anthropic.claudecode`, `policyHelper` runtime strings, key occurrence counts
- Filesystem: `/Library/Application Support/ClaudeCode/`, `/etc/claude-code/`,
  `~/.claude/remote-settings.json` — **all absent**, verified 2026-07-20
- `settings.md` §1.2 (paths, drop-in ordering), `permissions.md` §4 (managed-only key table)

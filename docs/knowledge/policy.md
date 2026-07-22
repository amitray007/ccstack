# Managed policy

> Admin-delivered settings that outrank everything, including CLI args · **Read-only policy** · **locked (never editable)**

## What it is

Managed policy is the settings an organization admin pushes to a device — the **highest tier of the
settings hierarchy; no other level can override it, including command-line arguments.** For ccstack
it is defined by one absolute rule: **managed settings are READ-ONLY.** ccstack must never create,
write, or delete any managed path, and the UI must render every policy-sourced value as **locked by
policy** — with the honest nuance that "sourced from managed settings" does **not** always mean
"enforced" (see the per-key lock state below).

**Absent on this machine.** `/Library/Application Support/ClaudeCode/`, `/etc/claude-code/`, and
`~/.claude/remote-settings.json` do not exist — **no managed policy of any kind is in force**. Every
behavioural claim here is documentation + binary-string verified, **none observed running.** ccstack
must handle absence as the **normal case**, not an error or incomplete-setup state.

## Where it lives — five delivery mechanisms, per OS

| OS | `managed-settings.json` | Drop-in dir | `managed-mcp.json` | MDM / registry |
|---|---|---|---|---|
| **macOS** | `/Library/Application Support/ClaudeCode/managed-settings.json` | `…/managed-settings.d/` | `…/managed-mcp.json` | managed-preferences domain `com.anthropic.claudecode` |
| **Linux / WSL** | `/etc/claude-code/managed-settings.json` | `/etc/claude-code/managed-settings.d/` | `/etc/claude-code/managed-mcp.json` | — |
| **Windows** | `C:\Program Files\ClaudeCode\managed-settings.json` | `…\managed-settings.d\` | `…\managed-mcp.json` | `HKLM\SOFTWARE\Policies\ClaudeCode`; `HKCU\…` is lowest-priority |

Five mechanisms share the same JSON shape: (1) **`policyHelper`** — a script that preempts all
others; (2) **server-managed settings** (claude.ai admin console, cached at
`~/.claude/remote-settings.json`); (3) **MDM / OS policy**; (4) **file-based `managed-settings.json`**;
(5) **drop-in `managed-settings.d/`**. Legacy `C:\ProgramData\ClaudeCode\managed-settings.json` is
**no longer supported since v2.1.75** — detecting a file there is free drift detection (report it
**inert**). The `HKCU` tier is user-writable and excluded from lock checks — render it as
"policy (user-writable, lowest priority)", never as an enforced lock.

## Configuration — precedence, and what actually enforces

### Managed sources do NOT merge across mechanisms (the trap)

Within the managed tier: `policyHelper` preempts everything; otherwise the **first source that
delivers a non-empty configuration wins** (server-managed checked first, then endpoint-managed).
**Sources do not merge** — an admin who sets key A on the server and key B in an MDM plist gets
**only key A**. ccstack must render the managed tier as **"one winning source", not a merged stack**,
and name which source won. (Exception: a small set of **cross-source lock keys** — the sandbox
allowlist locks, `forceRemoteSettingsRefresh` — are honored from *any* admin source; the full set is
undocumented, so lock state cannot be computed exhaustively.)

### `managed-settings.d/` DOES merge (the counter-trap)

Inside the file-based mechanism, fragments merge: `managed-settings.json` first as base, then all
`*.json` (skip dotfiles, byte-wise alphabetical) merged on top — scalars override, arrays
concat+dedupe, objects deep-merge. Numeric prefixes control order (`10-telemetry.json` →
`20-security.json`). **The asymmetry is the whole trap: fragments merge, mechanisms do not.**

### Precedence is NOT enforcement — lock state is per-key computed

Being sourced from managed settings does not mean a value is enforced:

| State | Meaning |
|---|---|
| **Locked** | A scalar from managed settings, **or** an array with its `allowManaged*Only` lock set |
| **Policy baseline** | An array from managed settings **without** a lock — lower scopes may *append* and widen it |
| **Unmanaged** | No managed contribution |

Managed **scalars** (`sandbox.enabled`, `disableAutoMode`, `model`) are genuinely enforced. Managed
**arrays that merge** (`permissions.allow`, `sandbox.excludedCommands`, `allowedMcpServers`,
`allowedDomains`) let a developer append entries that widen the policy — and `excludedCommands` has
**no lock at all**. So **ccstack must render "locked" as a per-key computed property, never a tier
badge**: showing a padlock on a policy-baseline key is a *security misrepresentation*. Also: a
user-scope `deny` **blocks a managed-scope `allow`** — deny/ask/allow ordering is evaluated over the
merged rule set and is not tier-aware, so an admin cannot force-*enable* a tool a user has denied.

### The keys that perform actual subtraction

Any key can be *set* by policy and win the scalar contest, but only these **discard lower-scope
contributions**: `allowManagedPermissionRulesOnly`, `allowManagedHooksOnly`,
`allowManagedMcpServersOnly`, `sandbox.filesystem.allowManagedReadPathsOnly`,
`sandbox.network.allowManagedDomainsOnly`, `strictKnownMarketplaces`, `blockedMarketplaces`,
`strictPluginOnlyCustomization`, `disableSideloadFlags`, `allowAllClaudeAiMcps`,
`forceRemoteSettingsRefresh`, `allowedChannelPlugins`, `channelsEnabled`, `pluginTrustMessage`,
`policyHelper`, `wslInheritsWindowsSettings`. `strictKnownMarketplaces`/`allowedMcpServers` are
**tri-state** (undefined = no restriction, `[]` = total lockdown, populated = allowlist).

### `managed-mcp.json` — exclusive control

A standalone file (not a settings key, cannot be server-delivered). **If deployed, Claude Code loads
only the servers it defines** — users cannot add any other MCP server, including plugin-provided
ones, and it suppresses claude.ai connectors unless `allowAllClaudeAiMcps` is set. `{ "mcpServers":
{} }` disables MCP entirely — **an empty map is meaningfully different from an absent file**; never
"clean up" an empty `mcpServers` object.

## How the data is structured and exposed

### On-disk shape

Same JSON shape as a normal `settings.json` (plus the standalone `managed-mcp.json`), living at the
system paths above. `~/.claude/remote-settings.json` is the **salvaged** server payload cache
(invalid entries stripped before caching).

### ccstack's type model — the R2 gate makes this read-only by *type*

The scanner classifies managed files under dedicated `SurfaceKind`s that map to the read-only tier
(`app/server/src/core/surface.ts`):

```ts
kind: "managed-settings"   tier: "ReadOnlyPolicy"   // SURFACE_TIER["managed-settings"]
```

This is enforced **at compile time, not by a runtime check**. `writeSurfaceFile` is generic over
`Tier extends WritableTier`, and `WritableTier = Extract<SurfaceTier, "EditableConfig">` — so a
`Surface<"ReadOnlyPolicy">` **cannot be passed to `writeSurfaceFile`; TypeScript rejects the call
before any test or lint runs.** `isReadOnlySurface(s)` narrows to the policy tier for rendering the
lock. The "managed settings are read-only" rule is therefore a property of the type system, not a
convention a future edit could quietly break.

When present, managed settings participate in the effective-config merge
(`app/server/src/core/effective-config.ts`) as the **highest** `ProvenanceSource` —
`policySettings`, which "cannot be overridden by anything lower". ccstack must reuse Claude Code's
own provenance token `policySettings` (150 binary refs) so the UI matches `/hooks` and `/doctor`.

### HTTP surface

**None yet.** `app/server/src/index.ts` wires only Skills routes. A future `/api/managed-policy`
would be **read-only** — a `GET` that lists policy-sourced values with per-key lock state, the
winning mechanism, and `claude doctor`'s stripped-entry warnings. **There is no `apply` counterpart
and there must never be one** — no dry-run/diff/apply for this surface.

## How ccstack handles it

- **Tier:** Read-only policy. Displayed, never written — and un-writable by type.
- **Effect timing:** **n/a / locked.** These are startup-only, admin-owned; ccstack does not mutate
  them, so there is no effect-timing chip — only a "locked by policy" badge and the enforcement
  caveat one click away.
- **Reads:** probe all three OS paths (a stale file on the wrong platform is free drift detection);
  detect the legacy Windows path and report it inert; enumerate `managed-settings.d/` per the merge
  rule; read `~/.claude/remote-settings.json` if present; read macOS managed preferences
  (`defaults read com.anthropic.claudecode`); **shell out to `claude doctor`** (the only read-only
  managed-policy oracle) for stripped-entry warnings; detect the provider-override bypass (§below).
- **Presenting:** every managed value carries which mechanism delivered it, which managed source
  *won* (and which were present-but-ignored), the **per-key lock state**, and any stripped-entry
  warnings.
- **Writes:** **none, ever.** The ten hard rules (below).

### The write rules (all "never")

Never create any managed path (creating one **fabricates organizational policy** on a machine that
has none). Never write to a managed path that exists — including "fixing" an invalid entry `claude
doctor` reported. Never write `~/.claude/remote-settings.json` (a server-owned cache; editing it is
the documented *tamper* scenario). Never write macOS managed preferences or the Windows registry
policy keys. Never offer a "request an exception"/"override policy" affordance. Never suggest a
provider override, `apiKeyHelper`, or an older binary as a way to make a setting editable (those are
documented bypasses — surfacing them turns ccstack into a policy-evasion tool). Never render a
managed **array** key as locked unless its `allowManaged*Only` lock is set. Never collapse
`allowedMcpServers: []` to absent or vice versa. Never present managed policy as an enforcement
guarantee. — The one legitimate write path, if ccstack ever *helps produce* a policy file for an
admin, is to write to a **staging path the user chooses** (e.g. `~/Desktop/`) and print the `sudo`
command for the admin to run themselves; ccstack never elevates, never invokes `sudo`, never writes
the destination.

## Honest constraints

- **Managed policy is a client-side control, not a security boundary.** On unmanaged devices a user
  can bypass it without admin/sudo — editing the cache, deleting it, running a modified/older
  binary, authenticating with another org, or **configuring a third-party provider**. ccstack must
  never present it as a guarantee; the honest framing is *"policy delivered by your organization"*.
- **A one-shell-export bypass is detectable.** Exporting a `CLAUDE_CODE_USE_*` var or a non-default
  `ANTHROPIC_BASE_URL` makes Claude Code skip the server-settings fetch entirely (Bedrock/Vertex/
  Foundry/gateways never fetch). If a provider override is present while `remote-settings.json`
  exists, server-managed policy is **not** being enforced — worth a security summary line.
- **Invalid entries parse tolerantly, but security fields fail *closed*.** A typo'd entry is
  stripped and the rest still enforced; but an invalid `allowedMcpServers` becomes an **empty
  allowlist** (no servers), `allowManagedMcpServersOnly`/`enforceAvailableModels` are treated as
  **`true`**, and `forceLoginOrgUUID` permits **no org to log in**. `requiredMinimum/MaximumVersion`
  fail **open** by design (a bad push can't block startup). `claude doctor` lists each stripped
  entry with source and field.
- **`serverName` is not a security control** in `allowedMcpServers`/`deniedMcpServers` — the docs say
  so verbatim; a user can label any server `github`. Adding the first `serverUrl` entry silently
  invalidates every `serverName` entry for remote servers — a lint worth building. `${VAR}` expands
  in policy entries too, so use literal URLs/commands for anything relied on for enforcement.
- **The full cross-source lock-key set is unenumerable** (docs say "such as"), and `policyHelper`'s
  failure semantics and invocation contract are undocumented — ccstack cannot compute lock state
  exhaustively and must say so rather than assert.
- **Server-managed settings withhold proxy/TLS/routing/credential env vars from the cache** until
  the server confirms the payload (2.1.198+), and certain delivered settings (shell commands, custom
  env vars, any hook, managed `claudeMd`) require **explicit user approval** or Claude Code exits.

## Build status

**Read tier wired end to end; no dedicated screen yet.** More built than "researched only":

- **Scanner probes it.** `app/server/src/core/scanner.ts` (~line 224) checks
  `/Library/Application Support/ClaudeCode/managed-settings.json` and, if present, pushes a
  `managed-settings` surface at the `managed` scope with the read-only tier.
- **The merge engine ranks it top.** `app/server/src/core/settings-sources.ts` reads it as the
  `policySettings` tier — the highest in the precedence chain — so any managed value **already
  resolves as the winner with `policySettings` provenance** in the Skills screen's per-scope rows,
  today, before any Policy UI exists.
- **The un-writability guarantee holds in the type system:**
  `SURFACE_TIER["managed-settings"] = "ReadOnlyPolicy"` (R2 gate), so no write path for it can
  compile.

**Not built:** a dedicated Policy screen and the "locked by policy" lock affordance. **Known
limitation the code itself flags:** `settings-sources.ts` notes the `managed-settings.d/` drop-in
directory is **not yet handled** (R1u-scoped), and the probe is **macOS-only** today. Absent on
this machine, so the screen's first-run state should say *"no organizational policy is in force"* —
accurate and the opposite of an error.

## Source

`docs/formats/managed-policy.md` (§1 five mechanisms + non-merge precedence, §2 paths, §3
`policyHelper`, §4 enforcement vs precedence + lock state, §5 `managed-mcp.json`, §6 server-managed
specifics, §8 read/write rules). Cross-refs: `settings.md` §1.2 (paths, drop-in ordering) & §3
(managed-scoped keys), `permissions.md` §4 (managed-only key table), `surface.ts` (R2 gate /
`ReadOnlyPolicy`), `effective-config.ts` (`policySettings`), decisions D3.

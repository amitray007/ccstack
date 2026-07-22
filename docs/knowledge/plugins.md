# Plugins

> Self-contained component bundles enabled per scope · **Editable config** · **reload**

A plugin is the coarsest lever ccstack owns and the one with the largest hidden blast radius: a
single `enabledPlugins` key can pull in dozens of skills, agents, commands, hooks, MCP servers,
LSP servers, monitors, themes, and output styles at once. This document reproduces the full
`plugin.json` schema, the `installed_plugins.json` v2 schema, and the `enabledPlugins` tri-state
model inline so the surface can be built from here; the exhaustive binary-verified reference is
[`../formats/plugins.md`](../formats/plugins.md), with dependencies in
[`../formats/plugin-dependencies.md`](../formats/plugin-dependencies.md).

## What it is

A plugin is a self-contained directory of components that extends Claude Code. It reaches a session
three **independent** ways, and this trichotomy is the single most important structural fact —
presence in `enabledPlugins` does not imply an install record, and an install record does not imply
enablement:

| Delivery | Where it lives | Install record? | Identity in `enabledPlugins` |
|---|---|---|---|
| Marketplace install | copied to `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/` | yes | `plugin@marketplace` |
| `@skills-dir` plugin | in place under `~/.claude/skills/<name>/` or `<cwd>/.claude/skills/<name>/` (needs `.claude-plugin/plugin.json`) | **no** | `<name>@skills-dir` |
| Session sideload | `claude --plugin-dir <dir>` / `--plugin-url <url>` | **no** | session-only, invisible on disk |

They are **independent stores ccstack must join**, not one source of truth. A `@skills-dir` plugin
is discovered in place on the next session with no marketplace, clone, or cache — the cheapest path
for a truth repo to materialize a plugin, but also why a scanner reading only
`installed_plugins.json` silently misses a whole class.

## Where it lives

| Store | Location | ccstack access |
|---|---|---|
| Enablement (`enabledPlugins`) | each scope's `settings.json` — user / project / local / managed | read + write (write one key at a time) |
| Install records | `~/.claude/plugins/installed_plugins.json` (v2) | read-only |
| Cached code | `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/` | **never write** — reaping is Claude Code's job |
| Marketplace manifests | `~/.claude/plugins/marketplaces/<mkt>/.claude-plugin/marketplace.json` | read-only |
| Per-plugin persistent data | `~/.claude/plugins/data/<sanitized-id>/` (`[^A-Za-z0-9_-]→-`) | read-only |
| Liveness markers | `<version>/.in_use/<pid>`, `~/.claude/plugins/.last_inuse_sweep` | read-only (may read "in use by N sessions"; never write) |

Marketplace plugins are **copied** into the cache, never used in place. Each installed version is
its own directory; an old version directory is orphaned on update/uninstall and reaped **7 days
later** (the grace period lets concurrent sessions that already loaded it keep running). Glob/Grep
skip orphaned version directories.

## Configuration

### `.claude-plugin/plugin.json` — the manifest (optional; `name` the only required field)

The manifest is **optional**: with none, components are auto-discovered in default locations and the
name is derived from the directory. `.claude-plugin/` holds **only** `plugin.json` — every other
directory (`skills/`, `agents/`, `commands/`, `hooks/`, `themes/`, `monitors/`, `output-styles/`)
must be at the **plugin root**; components nested inside `.claude-plugin/` are silently not found.

**Metadata fields** (`../formats/plugins.md` §2.2):

| Field | Type | Req | Semantics |
|---|---|:--:|---|
| `name` | string | **yes** | Unique id, kebab-case. **If the marketplace entry lists a different name, the marketplace entry name is what `enabledPlugins` keys and `/plugin` use** — not this one. |
| `$schema` | string | no | Editor hint; **ignored at load time**. |
| `displayName` | string | no | Human label for `/plugin` UI; falls back to `name`. **Not used for namespacing or lookup.** v2.1.143+. |
| `version` | string | no | Semver. **Setting it pins the plugin** — users update only when the string changes. Omit → git commit SHA. If also set in the marketplace entry, **`plugin.json` wins, silently**. |
| `description` | string | no | Brief purpose. |
| `author` | object | no | `{name, email?, url?}`. |
| `homepage` | string | no | Docs URL. |
| `repository` | string | no | Source URL. |
| `license` | string | no | SPDX id. |
| `keywords` | array\<string\> | no | Discovery tags. **Wrong type is a hard load error.** |
| `defaultEnabled` | boolean | no | Whether it starts enabled when the user has set nothing. Default `true`. v2.1.154+; earlier ignore it and enable on install. |

**Component-path fields** (`../formats/plugins.md` §2.3) — note the replace-vs-add asymmetry:

| Field | Type | Replaces or adds | Semantics |
|---|---|---|---|
| `skills` | string\|array | **ADDS** to default `skills/` | `<name>/SKILL.md` dirs. *Exception:* a marketplace entry whose source resolves to the marketplace root **replaces** the default scan. |
| `commands` | string\|array | **REPLACES** default `commands/` | flat `.md` or dirs. |
| `agents` | string\|array | **REPLACES** default `agents/` | agent `.md` files. |
| `outputStyles` | string\|array | **REPLACES** default `output-styles/` | |
| `hooks` | string\|array\|object | own merge rules | path(s) or inline config. |
| `mcpServers` | string\|array\|object | own merge rules | path(s) or inline config. |
| `lspServers` | string\|array\|object | own merge rules | LSP configs. |
| `experimental.themes` | string\|array | **REPLACES** default `themes/` | future release will require the `experimental.*` prefix. |
| `experimental.monitors` | string\|array | **REPLACES** default `monitors/` | same. |
| `userConfig` | object | — | values prompted at enable time (below). |
| `channels` | array | — | channel declarations bound to an MCP server. |
| `dependencies` | array | — | `["helper-lib", {"name":"secrets-vault","version":"~2.1.0"}]`. |

Paths must be **relative to the plugin root and start with `./`**; absolute paths and post-install
`../` traversal fail. To keep a default *and* add more, list it: `"commands": ["./commands/", "./extras/"]`.

**`userConfig`** declares values prompted at enable time; non-sensitive ones store under
`pluginConfigs[<id>].options` in **user settings only** (2.1.207+ ignores project/local `pluginConfigs`
— render them **inert**), sensitive ones in the macOS Keychain. Each field: `type`
(`string`|`number`|`boolean`|`directory`|`file`), `title`, `description` (all required), plus optional
`sensitive`, `required`, `default`, `multiple`, `min`/`max`. **Security carve-out (2.1.207+):**
shell-form hook commands, monitor commands, and MCP `headersHelper` **reject** `${user_config.*}`.

**`dependencies`** (`../formats/plugin-dependencies.md` §2): each element is a string
(`"audit-logger"` or qualified `"audit-logger@acme-shared"`) or `{name, version?, marketplace?}`.
`version` is an npm **semver range**; `marketplace` is **blocked** unless the root marketplace
allowlists it via `allowCrossMarketplaceDependenciesOn`. A manifest of only `name` + `dependencies`
is a **bundle** — one key, N plugins enabled.

**Frequency across the 58 real `plugin.json` on this machine** (`../formats/plugins.md` §2.1): only
`name` is universal (58/58); `description` 54, `author` 49, `version` 28 (so **30 of 58 carry no
`version`** and are SHA-versioned), `keywords` 12, `homepage` 11, `repository`/`license` 9, `skills`
5, `commands` 2, `hooks` 2 (**seen as string AND array**), `mcpServers` 2 (**object AND array**),
`agents` 1. No real manifest uses `displayName`, `defaultEnabled`, `userConfig`, `channels`,
`dependencies`, `lspServers`, `outputStyles`, or `experimental.*`. **Treat every field except `name`
as absent-by-default; never render a missing key as an error.**

Real manifest — `impeccable`, which **relocates its skills into a dotfile dir** (any scanner
assuming `<plugin>/skills/` finds zero of its 21 skills):
`~/.claude/plugins/cache/impeccable/impeccable/1.6.0/.claude-plugin/plugin.json`
```json
{
  "name": "impeccable",
  "description": "Design vocabulary and skills for frontend development. Includes 21 skills …",
  "version": "1.6.0",
  "author": { "name": "Paul Bakaus", "email": "paul@paulbakaus.com" },
  "homepage": "https://impeccable.style",
  "repository": "https://github.com/pbakaus/impeccable",
  "skills": "./.claude/skills"
}
```

### `installed_plugins.json` v2 — the install registry

`~/.claude/plugins/installed_plugins.json`. `version` is the **file-format** version (2). `plugins`
maps qualified id → an **array** of install records (same plugin can be installed at multiple scopes).

| Field | Type | Always? | Semantics |
|---|---|:--:|---|
| `scope` | `"user"`\|`"project"`\|`"local"`\|`"managed"` | yes | which settings scope this **install** belongs to (independent of enablement) |
| `installPath` | string (abs) | yes | `.../cache/<marketplace>/<plugin>/<version>/` — last segment is the **resolved version string**, literally `unknown` for unversioned plugins |
| `version` | string | yes | resolved version, **or the literal `"unknown"`** |
| `installedAt` | ISO 8601 | yes | first install |
| `lastUpdated` | ISO 8601 | yes | last update |
| `gitCommitSha` | 40-hex | **no** | source commit; genuinely absent on some records (`swift-lsp`) |
| `projectPath` | string (abs) | only when scope is `project`/`local` | which project the install belongs to |

**Version resolution ladder** (`../formats/plugins.md` §7.2): `plugin.json` `version` → marketplace
entry `version` → git commit SHA → `"unknown"`. Version is the **cache key** for updates, so two
upstream states that both resolve to `unknown` compare equal — **ccstack cannot compute "update
available" for `version: "unknown"` and must never show a green "up to date" there.**

Live registry on this machine (11 records) — note the three `unknown`-version plugins share one SHA
(`aae862b7…`, the marketplace repo's commit), and two records (`swift-lsp`, `rust-analyzer-lsp`)
have **no `gitCommitSha`** and **no `plugin.json` at all** in their cache dir (only `LICENSE`,
`README.md`, `.in_use/`):
```json
"frontend-design@claude-plugins-official": [{ "scope": "user",
  "installPath": ".../claude-plugins-official/frontend-design/unknown",
  "version": "unknown", "installedAt": "2026-03-07T14:28:07.445Z",
  "lastUpdated": "2026-07-22T10:53:30.324Z",
  "gitCommitSha": "aae862b7b79e7abaa1594842f343a84f7b5dafb0" }],
"marketing-skills@marketingskills": [{ "scope": "project",
  "projectPath": "/Users/maverick/code/projects/scaleup-studio/website",
  "installPath": ".../marketingskills/marketing-skills/2.5.1",
  "version": "2.5.1", … }],
"swift-lsp@claude-plugins-official": [{ "scope": "user",
  "installPath": ".../claude-plugins-official/swift-lsp/1.0.0",
  "version": "1.0.0", "installedAt": "2026-04-25T23:20:11.936Z",
  "lastUpdated": "2026-04-25T23:20:11.936Z" }]   // <- no gitCommitSha
```

### `enabledPlugins` — the tri-state map

**Key format:** `"<plugin-name>@<marketplace-name>": <value>`, where `<plugin-name>` is the
**marketplace entry name** (wins over `plugin.json`'s `name`), and `@skills-dir` plugins use the
literal segment `skills-dir`. **Value semantics — the whole game:**

| State | Meaning |
|---|---|
| `true` | explicitly enabled at this scope |
| `false` | explicitly **disabled** at this scope (an active override) |
| **absent** | no opinion here — defer to lower scopes, then `defaultEnabled`, then `true` |

`false` is **not** absent. `enabledPlugins` is an **open map** that merges **key-by-key** across
scopes, higher precedence winning **per key**. So a project's `settings.json` with `"foo@bar": false`
**overrides** a user-scope `"foo@bar": true`. Precedence, highest first: managed → CLI flags → local
(`settings.local.json`) → project (`settings.json`) → user (`~/.claude/settings.json`). When no scope
has an opinion, the decider chain is: any existing `enabledPlugins` entry (persists across updates) →
a dependency requirement (Claude Code writes explicit `true`) → marketplace-entry `defaultEnabled` →
`plugin.json` `defaultEnabled` → `true`.

Live user `enabledPlugins` (10 keys, all `true`), plus the two project files that make the join
anomalies concrete:
```jsonc
// ~/.claude/settings.json — 10 plugins true at user scope
// …/scaleup-studio/.claude/settings.json:
{ "enabledPlugins": { "shopify-plugin@shopify-ai-toolkit": true } }
// …/scaleup-studio/website/.claude/settings.json — note the ORPHAN key:
{ "enabledPlugins": {
    "frontend-design@claude-code-plugins": true,   // marketplace does NOT exist (real one is claude-plugins-official)
    "marketing-skills@marketingskills": true } }
```

## How the data is structured and exposed

ccstack does **not** hand raw files to the client. It joins two independent stores (the install
registry and merged settings), resolves the tri-state per plugin, and exposes it as JSON.

### Server read model — `app/server/src/core/installed-plugins.ts`

The registry is read with a **deliberately minimal** type — only `scope`/`installPath`/`version`;
`gitCommitSha`/`lastUpdated`/`projectPath` are **ignored today**, so update-detection metadata is not
yet modeled:
```ts
interface InstalledPluginsFile {
  version: number;                                                          // file-format version (2)
  plugins: Record<string, Array<{ scope: string; installPath: string; version: string }>>;
}
// join key returned to callers (defined in skills.ts):
interface InstalledPluginEntry { pluginId: string; /* "<plugin>@<marketplace>" */ installPath: string; }

export function isInstalledPlugin(userDir, pluginId): boolean            // registry check regardless of enablement (for undo)
export function listEffectivelyEnabledPlugins(userDir, settingsSources): InstalledPluginEntry[]  // registry × tri-state === "enabled"
```
The file comment records *why* it reads the registry rather than walking cache folders: the version
segment can be the literal `"unknown"`, so a path-guessing scanner would silently miss real plugins.

### On-disk → effective value (the merge)

`app/server/src/core/effective-config.ts` registers `enabledPlugins` as an **open-map-deep-merge**
key (alongside `skillOverrides`, `extraKnownMarketplaces`, `pluginConfigs`, `modelOverrides`):
```ts
const OPEN_MAP_DEEP_MERGE_KEYS = new Set([
  "enabledPlugins", "extraKnownMarketplaces", "pluginConfigs", "skillOverrides", "modelOverrides",
]);
export const SETTINGS_PRECEDENCE: ProvenanceSource[] = [
  "policySettings", "flagSettings", "localSettings", "projectSettings", "userSettings",  // highest → lowest
];
```
The open-map branch spreads tiers **lowest-precedence-first** so higher tiers overwrite per key,
then the tri-state read classifies the merged entry:
```ts
export type PluginEnablementState = "enabled" | "disabled" | "no-opinion";
export function computePluginEnablementState(sources, pluginId) {
  const merged = computeEffectiveKey(sources, "enabledPlugins").value;
  if (!merged || !(pluginId in merged)) return "no-opinion";   // ABSENT — defer down the chain
  const val = merged[pluginId];
  if (val === true) return "enabled";
  if (val === false) return "disabled";                        // FALSE ≠ absent (active override)
  return Array.isArray(val) ? "enabled" : "no-opinion";        // array form = per-tool subset
}
```

### HTTP surface — `app/server/src/index.ts`

Two real routes exist, both following the dry-run → apply contract (`/diff` computes a `Diff`
without touching disk; `/apply` takes that same `Diff` back):

| Route | Body | Returns |
|---|---|---|
| `POST /api/plugins/:id/enablement/diff` | `{ enabled: boolean }` | `{ diff }` — a proposed single-file `settings.json` change |
| `POST /api/plugins/:id/enablement/apply` | `{ diff }` | `{ result }` — applied atomically |

Real request/response (user scope, disable):
```jsonc
// POST /api/plugins/impeccable@impeccable/enablement/diff   { "enabled": false }
{ "diff": { "summary": "Disable 'impeccable@impeccable' at Global scope",
    "files": [ { "path": "/Users/maverick/.claude/settings.json",
                 "before": "…\"impeccable@impeccable\": true…", "after": "…removed…" } ] } }
```
Guards: `isInstalledPlugin` 404s an unknown id; the applied diff must be a **single file** targeting
exactly the scope's expected `settings.json` path, or it is rejected. The diff route also computes
**shadowed plugin-skill names** so disabling a source can restore native skill behavior. Note the
write is a **user-scope boolean enable/disable** — the *read* model is tri-state, but the
per-scope/tri-state write UI is not built. These routes back the Skills screen's plugin-source
controls; there is **no dedicated Plugins screen**.

## How ccstack handles it

- **Tier:** Editable config. In the type model (`surface.ts`) enablement rides on the `settings`
  `SurfaceKind` (`SURFACE_TIER.settings = "EditableConfig"`); the cache and `installed_plugins.json`
  are read-only inputs, not writable surfaces.
- **Effect timing:** **reload** — an `enabledPlugins` toggle needs `/reload-plugins` or a new
  session, *not* live. A plugin's **monitors keep running until session end** and need a full
  restart even after a reload; that is a distinct chip, not to be merged with "reload".
- **Toggle:** `enabledPlugins`, **tri-state per scope** (`on`/`off`/`inherit`). "Inherit" means
  **deleting the key**, never writing `false`.
- **Reads:** join the install registry with the merged `enabledPlugins` per selected cwd/scope,
  tag the winning scope for provenance.
- **Writes** (`../formats/plugins.md` §7.6): write only the one key into the one scope file, never
  rewrite the whole object; preserve key order and formatting; "inherit" deletes the key; managed is
  locked; **compute the dependency closure before any enable/disable** rather than discovering it
  from a failed CLI command.

## Honest constraints

- **Install scope and enablement scope are independent axes**, never one "scope" field.
  `marketing-skills@marketingskills` is installed at *project* scope (`projectPath:
  …/scaleup-studio/website`) yet `true` in the *user* `enabledPlugins` — model two columns.
- **Enablement is cwd-dependent.** `shopify-plugin@shopify-ai-toolkit` is enabled only inside the
  `scaleup-studio` project, so `claude plugin list --json` reports it `enabled: false` from any other
  cwd. There is no global "enabled" boolean; the scope selector drives the whole computation.
- **The disable cascade — and ccstack must implement the guard itself.** Disabling a plugin removes
  *every* component it ships at once: `compound-engineering` also removes **43 agents**, `superpowers`
  **4 hooks**, `shopify-plugin` **an MCP server** (D9, verified). Worse, disabling is a **graph
  question**: the CLI *refuses* to disable a plugin another enabled plugin depends on
  (`reverseDependents` computed internally), but that guard lives only in the CLI. **Editing a
  settings file has no validator**, and direct settings editing is ccstack's chosen write path —
  so on the next load the dependent is silently disabled with a `dependency-unsatisfied` error.
  ccstack must reimplement the reverse-dependency check (`../formats/plugin-dependencies.md` §4.2/§4.3)
  and block or confirm; a "Disable anyway" escape hatch is allowed, but the consequence must be shown
  in outcome terms with the exact file diff.
- **Enabling silently writes permanent `true` for dependencies**, overriding `defaultEnabled: false`,
  and those survive removal of the plugin that caused them — dependency resolution is a machine writer
  that converts a tri-state deferral into a permanent override behind the user's back.
- **A live orphan `enabledPlugins` key exists.** `"frontend-design@claude-code-plugins": true` in the
  website project points at a marketplace not in `known_marketplaces.json` (the real one is
  `claude-plugins-official`) — stale drift from a renamed marketplace. ccstack detects
  marketplace-unknown keys and offers "remove stale key" (feeds the Audit surface, D7).
- **Do not require a manifest.** 2 of 11 installed plugins (`swift-lsp`, `rust-analyzer-lsp`) have no
  `plugin.json`; their marketplace entries set `strict: false` and declare `lspServers` inline, so the
  definition lives in a different file entirely.
- **Do not assume `<plugin>/skills/`.** `impeccable` points `skills` at `./.claude/skills`; a naive
  scanner reports zero skills for it.
- **Never show a green "up to date" badge for `version: "unknown"`.** Update detection is genuinely
  unreliable there (three live plugins); render "unversioned (tracks marketplace)" + short SHA, and
  render an explicit `version` as **"pinned to X"**, distinct from up-to-date.
- **`pluginConfigs` at project/local scope is inert on 2.1.207+** — render it as such, not as
  effective config; writing there is a silent no-op.
- **Read raw files for truth; use `claude plugin list --json` only as a cross-check** — it collapses
  the tri-state to one boolean and drops orphan keys, exactly the anomalies ccstack must expose.
- **Never write to `~/.claude/plugins/cache/` or `.in_use/`.** Reaping is Claude Code's, coordinated
  through the `.in_use/<pid>` liveness markers and `.last_inuse_sweep` (both undocumented).
- **Sideloaded plugins (`--plugin-dir`/`--plugin-url`) are invisible on disk** — so any "this is
  everything loaded" claim is false; prefer "everything configured".

## Build status

**Read model + enablement toggle built; the disable-cascade dependency guard is specified but NOT
built.** Nav shows **Plugins** as a row (11 install records on this machine); only Skills has a real
screen. What exists and is wired: the registry read model (`installed-plugins.ts`), the tri-state
resolver (`computePluginEnablementState`), and the `/api/plugins/:id/enablement/diff|apply` routes
(a user-scope boolean enable/disable, backing the Skills screen's plugin-source controls — not a
plugin manager). What is **specified but unbuilt**: the reverse-dependency / disable-cascade guard
(the central `plugin-dependencies.md` §4 finding), the join/anomaly detectors (orphan keys,
enabled-not-installed), update-detection metadata (`gitCommitSha` is read from disk but dropped by
the read model), the full tri-state per-scope write UI, and any dedicated Plugins screen.

## Source

`../formats/plugins.md` (§2 manifest schema, §7.1 install-record schema, §7.2 `unknown` versioning,
§7.3 `enabledPlugins` tri-state, §7.4 the four live join anomalies, §7.6 safe read/write, §7.7 effect
timing), `../formats/plugin-dependencies.md` (§4 the disable guard, §5 error codes),
`../formats/marketplaces.md`. Code: `app/server/src/core/{surface,effective-config,installed-plugins,skills}.ts`,
`app/server/src/index.ts`. Decisions D7 (orphan key/cascade → Audit), D9 (verified cascade counts),
D3 (never write `~/.claude.json`).

# LSP servers

> Language servers that feed Claude compiler diagnostics and navigation · **Read-mostly inventory**
> (definitions are plugin-owned; enablement controls the whole plugin) · **new session**

## What it is

Claude Code embeds a Language Server Protocol client. A configured LSP server is spawned as a
subprocess, fed `textDocument/*` notifications as Claude reads and edits files, and queried for
navigation (`goToDefinition`, hover, references). Its `publishDiagnostics` output is injected back
into the agent's context after edits — so the model sees compiler errors it caused without running
a build.

**The headline: LSP is a plugin-only surface.** There is **no** `~/.claude/lsp.json`, **no**
`settings.json` key that defines a server, and **no** project-level `.lsp.json` read outside a
plugin. To add an LSP server, a user must install or author a plugin — there is no lighter-weight
scope. This machine has two LSP plugins enabled: `rust-analyzer-lsp` and `swift-lsp`.

## Where it lives

`lspServers` is declared in a **plugin manifest** — but on this machine the real definitions live in
the **marketplace manifest**, not in any `.lsp.json`:

| Source | Path | Note |
|---|---|---|
| Plugin manifest | `<plugin>/.claude-plugin/plugin.json` → `lspServers` | Preferred; a 3-way union (below) |
| Plugin `.lsp.json` | `<plugin>/.lsp.json` | Only when `lspServers` is absent or names a path. **Path traversal (`..`, absolute) is blocked** |
| **Marketplace entry** | `<marketplace>/.claude-plugin/marketplace.json` → per-plugin `lspServers` | **The only live source here** — required reading |
| Catalog cache | `~/.claude/plugins/plugin-catalog-cache.json` → `components.lspServers` | Cheap server-name inventory; verify against the manifest |

The 12 official LSP plugins ship **only `README.md` + `LICENSE`** — no `plugin.json`, no
`.lsp.json`. Verified here:

```
$ ls -a ~/.claude/plugins/marketplaces/claude-plugins-official/plugins/rust-analyzer-lsp
.  ..  LICENSE  README.md          # swift-lsp is identical
$ find ~/.claude -maxdepth 4 -name '.lsp.json'   # → (nothing)
```

So a scanner that only walks `plugin.json` files reports **zero** LSP servers while two are live.
That is the single most likely LSP scanning bug — **read `lspServers` from both the plugin manifest
and the marketplace entry.**

## Configuration

### The `lspServers` declaration — a three-way union

| Form | Value | Meaning |
|---|---|---|
| **Path** | `"./.lsp.json"` | JSON file relative to plugin root, containing the server map |
| **Inline object** | `{ "<name>": {…} }` | Server configs keyed by server name |
| **Array** | `[path \| object, …]` | Mixed list, merged |

When the key is **absent**, `<plugin>/.lsp.json` is loaded if present (convention over
configuration). A marketplace entry may also carry `"lspServers": null` — a real case here
(`liquid-lsp`), meaning "no LSP server declared".

### Server definition schema

From the binary's `S.strictObject` — **unknown keys are a hard validation error** (unlike the
tolerant plugin-manifest top level). Every row confidence High:

| Field | Type | Required | Default | Semantics |
|---|---|---|---|---|
| `command` | string, min 1 | **yes** | — | Executable. **Must not contain a space unless it starts with `/`** (§ trap below) |
| `extensionToLanguage` | record<string,string>, **≥1 entry** | **yes** | — | Extension → LSP language ID. The whole mapping model; there is no separate `languages` field |
| `args` | string[] | no | — | Argv after `command` |
| `transport` | `"stdio" \| "socket"` | no | `"stdio"` | `socket` is *accepted* by the schema; whether it is implemented is **unverified** |
| `env` | record<string,string> | no | — | Extra env for the subprocess |
| `initializationOptions` | unknown | no | — | Passed in the LSP `initialize` request |
| `settings` | unknown | no | — | Pushed via `workspace/didChangeConfiguration` |
| `workspaceFolder` | string | no | session cwd | Workspace root reported to the server |
| `startupTimeout` | positive int (ms) | no | — | Max wait for startup (`jdtls`/`kotlin-lsp` use `120000`) |
| `shutdownTimeout` | positive int (ms) | no | — | Graceful-shutdown bound. v2.1.205+ |
| `restartOnCrash` | boolean | no | `true` | v2.1.205+ |
| `maxRestarts` | non-negative int | no | — | Restart attempts before giving up |
| `diagnostics` | boolean | no | `true` | `false` keeps navigation but **suppresses diagnostic injection into context** — the token-cost knob |

**The `command` space rule is a real trap.** `"typescript-language-server --stdio"` is *rejected*;
use `"typescript-language-server"` + `args: ["--stdio"]`. An absolute path may contain spaces (the
`startsWith("/")` escape hatch). The plugin otherwise fails to load with the error only visible in
`claude --debug`.

### `extensionToLanguage` is case-insensitive

Keys are lowercased before matching. There is no `languageToExtension`, no globs, and no filename
matching (a bare `Makefile` cannot be mapped — extensions only). `clangd-lsp`'s map lists both `.C`
and `.c` (and `.H`/`.h`); after lowercasing these are **duplicate keys, later wins silently** — a
concrete case-collision to flag.

## How the data is structured and exposed

### On-disk shape (real, this machine)

The two enabled servers, verbatim from
`~/.claude/plugins/marketplaces/claude-plugins-official/.claude-plugin/marketplace.json`:

```json
{ "name": "rust-analyzer-lsp", "source": "./plugins/rust-analyzer-lsp",
  "category": "development", "strict": false,
  "lspServers": { "rust-analyzer": { "command": "rust-analyzer",
                                      "extensionToLanguage": { ".rs": "rust" } } } }

{ "name": "swift-lsp", "source": "./plugins/swift-lsp",
  "category": "development", "strict": false,
  "lspServers": { "sourcekit-lsp": { "command": "sourcekit-lsp",
                                      "extensionToLanguage": { ".swift": "swift" } } } }
```

Both `enabledPlugins` entries in `~/.claude/settings.json` are `true`
(`rust-analyzer-lsp@claude-plugins-official`, `swift-lsp@claude-plugins-official`), and both
commands resolve on `PATH` here (`/Users/maverick/.cargo/bin/rust-analyzer`,
`/usr/bin/sourcekit-lsp`) — so no dead-server drift on this machine, though the check still matters.

### How ccstack's type model represents it

`app/server/src/core/surface.ts` defines `SurfaceKind` **`"lsp-config"`**, pinned to
`SURFACE_TIER["lsp-config"] = "EditableConfig"`. Read that carefully alongside the reality: the
*kind* is nominally EditableConfig (a `.lsp.json` a ccstack-authored plugin could write), but there
is **no user-scope LSP config to edit** — the two live servers are marketplace-cached. So in
practice definitions are a **read-only inventory**; the only safe write is whole-plugin enablement
through the existing scoped `enabledPlugins` flow. `app/server/src/core/lsp.ts` now returns:

- one row per plugin installation and server definition, preserving User, Project, Local, and
  Managed install scope;
- the sanitized server schema (command, args, extension map, lifecycle flags, and only environment
  key names — never values);
- strict-schema diagnostics, case-collision diagnostics, cross-plugin extension conflicts, and
  executable-on-`PATH` health;
- definition origin and source path across marketplace entry, plugin manifest, or `.lsp.json`;
- the read-only `lspRecommendation*` state, including the five-dismissal auto-disable latch.

### Settings keys — `lspRecommendation*` (read-only, in `~/.claude.json`)

Claude Code suggests installing an LSP plugin for an uncovered extension. Three keys govern it —
**all undocumented, all in `~/.claude.json`**, not `settings.json`:

| Key | Type | Live here | Meaning |
|---|---|---|---|
| `lspRecommendationDisabled` | boolean | `null` | `true` suppresses all recommendations |
| `lspRecommendationNeverPlugins` | string[] | `null` | per-plugin "never suggest" list |
| `lspRecommendationIgnoredCount` | number | **`1`** | dismissals — **a latch: ≥5 disables recommendations permanently and silently** |

Also live: `pluginUsageLspGraceAppliedIds: ["rust-analyzer-lsp@…", "swift-lsp@…"]` — the
unused-plugin reaper's grace ledger (LSP plugins legitimately show zero "usage"). **Runtime state,
not config: never write it**, and never present a zero-usage LSP plugin as a removal candidate.

### HTTP surface

`GET /api/lsp` returns the Global view (User and Managed plugin installs).
`GET /api/lsp?view=project&projectDir=<canonical-root>` returns only Project and Local installs for
that folder. A Project view without `projectDir` is rejected. Enablement reuses the reviewed
`/api/plugins/:id/enablement/{diff,apply}` routes because Claude has no per-LSP-server toggle.

## How ccstack handles it

- **Tier:** existing third-party definitions remain a **read-only inventory + drift detector**.
  ccstack can now author a new one-server plugin from the web UI and keeps its editable truth
  source outside Claude's derived installation cache.
- **Effect timing:** **new session.** Servers are collected at plugin load; a `.lsp.json` edit has
  no watcher. A plugin update mid-session keeps the old `${CLAUDE_PLUGIN_ROOT}` until
  `/reload-plugins`. First touch of a matching file spawns the server lazily *within* the session.
- **Toggle:** there is **no per-server toggle**. The only lever is enabling/disabling the **whole
  plugin** via `enabledPlugins` in a ccstack-owned settings file (see [plugins](plugins.md)).
- **Reads:** walk plugin manifests **and** marketplace entries, resolve the 3-way union, and run the
  four drift checks (below).
- **Writes:** whole-plugin enablement uses scoped `enabledPlugins` dry-run/apply. New custom servers
  use a reviewed plugin-authoring operation: write the marketplace + manifest + `.lsp.json`, run
  `claude plugin validate`, register the local marketplace, and install its one plugin at User,
  Project, or Local scope. `lspRecommendation*` is **never** written (it lives in
  `~/.claude.json`, D3).

## Honest constraints

- **ccstack can list and toggle the providing plugin, but cannot toggle a server individually.**
  Scope belongs to the plugin installation: Global shows User/Managed; Project shows only that
  folder's Project/Local installs. Present definitions as inventory, not an editor — say so plainly.
- **A `plugin.json`-only scanner finds 0 of 2 live servers.** Marketplace entries are mandatory
  reading. This is the most likely bug.
- **Missing-binary drift is invisible from the CLI.** An enabled LSP plugin whose `command` does not
  resolve on `PATH` is a silently dead server. Both resolve here today; the check is still a strong
  day-one health check.
- **Extension conflicts have no deterministic, stable winner** — "first registered" follows plugin
  load order. Report the conflict, **never predict the winner** (same rule as colliding agent
  names).
- **Case-collision in `extensionToLanguage`** (`.C`/`.c`) silently drops the earlier mapping — a
  real check against `clangd-lsp`.
- **The 5-strike recommendation latch** turns suggestions off with no setting the user wrote.
  Surface `lspRecommendationIgnoredCount >= 5` as "LSP suggestions are off (auto-disabled)".
- **`strictObject` — do not offer arbitrary passthrough fields** in any editor; an unknown key is a
  hard load failure. Yet still preserve unknown keys byte-faithfully on any round-trip.
- **`transport: "socket"` is accepted but unverified** — do not offer it as a first-class option.

## Build status

**Custom authoring slice built.** `core/lsp.ts`, `GET /api/lsp`, and the LSP screen implement
scope-separated inventory, safe whole-plugin toggles, source provenance, missing-binary checks,
case-insensitive conflict detection, strict-schema findings, and the recommendation latch. The UI
routes update/uninstall and broader component management to Plugins instead of editing derived
plugin cache files. `core/custom-lsp.ts` and `POST /api/lsp/custom/{preview,apply}` add a reviewed
creation flow:

| Install scope | Editable source of truth | Claude install scope |
|---|---|---|
| Global · User | `<ConfigRoot>/ccstack/lsp/<plugin>` | `user` |
| Project · shared | `<project>/.ccstack/lsp/<plugin>` | `project` |
| Local · private | `<ConfigRoot>/ccstack/projects/<project-hash>/lsp/<plugin>` | `local` |

Each custom LSP owns a unique local marketplace and plugin. This is intentional: Claude's
enablement unit is the whole plugin, so one server per plugin makes the existing toggle equivalent
to an individual custom-server toggle. The marketplace declaration and plugin installation use
the same scope. Claude still materializes marketplace runtime state into its per-user store, so
parallel projects share that cache; the review UI states this explicitly. Editing and deleting
authored definitions are the next management slice.

## Source

`docs/formats/lsp.md` (§1 plugin-only, §2 union + marketplace source, §3 schema + `command` trap,
§4 case-insensitive mapping + conflicts, §6 `lspRecommendation*`, §8 read/write guidance).
`app/server/src/core/surface.ts` (`"lsp-config"` → EditableConfig). Real data: marketplace.json
`rust-analyzer-lsp`/`swift-lsp` entries; `~/.claude.json` `lspRecommendation*` /
`pluginUsageLspGraceAppliedIds`; `enabledPlugins`.

# Marketplaces

> Catalogs of plugins (`marketplace.json`) plus the runtime stores that track them · **Editable config** · **reload**

## What it is

A marketplace is a **catalog** — one `marketplace.json` file (in a git repo, on disk, or at a URL)
listing plugins and where to fetch each. It provides discovery, version tracking, and updates; it
is not a registry service. The surface is a **join of three stores**: the `extraKnownMarketplaces`
*declaration* (a settings key ccstack owns), `known_marketplaces.json` *runtime registration*
(what's actually cloned), and the remotely-fetched `blocklist.json` / `plugin-catalog-cache.json`
(read-only). Declared ≠ registered ≠ installable, so ccstack must diff the stores, not trust one.

Self-hosting matters here specifically: the ccstack **truth repo becomes its own marketplace** — a
`.claude-plugin/marketplace.json` whose entries point at local `plugins/<name>/` dirs — which is how
ccstack materializes managed config as a first-class Claude Code plugin source.

**Live corpus:** 5 real marketplaces under `~/.claude/plugins/marketplaces/` (including the
257-entry `anthropics/claude-plugins-official`); 4 declared in the user's `extraKnownMarketplaces`.

## Where it lives

| Store | Path | Owner |
|---|---|---|
| Canonical catalog | `<repo-root>/.claude-plugin/marketplace.json` | catalog author |
| Declaration | `extraKnownMarketplaces` in each scope's `settings.json` | ccstack-writable |
| Registration (runtime) | `~/.claude/plugins/known_marketplaces.json` | Claude Code — read-only |
| Local clones | `~/.claude/plugins/marketplaces/<name>/` | Claude Code — read-only |
| Blocklist (remote) | `~/.claude/plugins/blocklist.json` (mode `600`) | remote fetch — read-only |
| Discovery cache | `~/.claude/plugins/plugin-catalog-cache.json` (366 KB, `600`) | remote fetch — read-only |

**Glob `.claude-plugin/marketplace.json` *exactly*** — real repos ship sibling `.cursor-plugin/`
catalogs (`compound-engineering-plugin`, `shopify-ai-toolkit`) that a `**/marketplace.json` glob
would wrongly pick up. `extraKnownMarketplaces` is **not** a complete list — the built-in
`claude-plugins-official` is absent from it but present in `known_marketplaces.json`, so deriving
the marketplace list from settings alone under-reports.

## Configuration — `marketplace.json` schema

### Top-level

| Field | Req | Semantics |
|---|:--:|---|
| `name` | **yes** | Marketplace id, kebab-case. **Public-facing** (`plugin@name`). One per name per user — a second with the same name *replaces* the first |
| `owner` | **yes** | `{name (req), email?}`; `url` also seen in the wild |
| `plugins` | **yes** | Array of plugin entries |
| `$schema` | no | Editor autocomplete; **ignored at load** |
| `description` / `version` | no | **Also accepted under `metadata`** — and 4 of 5 real marketplaces use the `metadata` form. Read both: `description ?? metadata?.description` |
| `metadata.pluginRoot` | no | Base dir prepended to relative sources — `"./plugins"` lets entries write `"source": "formatter"` |
| `allowCrossMarketplaceDependenciesOn` | no | Other marketplaces this one's plugins may depend on; unlisted → blocked at install |
| `renames` | no | Map former plugin `name` → current, or `null` if removed (v2.1.193+) |

**Reserved names** (`claude-plugins-official`, `agent-skills`, `first-party-plugins`, `healthcare`,
… — a *growing* list) cannot be used by third parties, and are **re-checked on every load**: a
marketplace whose name later becomes reserved silently stops loading. ccstack must validate its own
truth-repo marketplace name against this list on every run.

### Plugin entries

Required: `name` (kebab-case, public-facing, **keys `enabledPlugins` and overrides `plugin.json`'s
name**) and `source`. Optional metadata: `displayName`, `description`, `version`, `author`,
`homepage`, `repository`, `license`, `keywords`, `category`, `tags`, `strict`, `relevance`,
`defaultEnabled`. Optional component config: `skills`, `commands`, `agents`, `hooks`, `mcpServers`,
`lspServers`. Across the 257 official entries, `243 carry no version` (SHA-versioned) and `15 use
strict: false`.

**Source types** (five):

| Source | Fields | Notes |
|---|---|---|
| relative path string | `"./my-plugin"` | Must start with `./`; resolves against **marketplace root** |
| `github` | `repo`, `ref?`, `sha?` | `owner/repo` |
| `url` | `url`, `ref?`, `sha?` | `.git` suffix optional |
| `git-subdir` | `url`, `path`, `ref?`, `sha?` | Sparse partial clone |
| `npm` | `package`, `version?`, `registry?` | Via `npm install` |

When both `ref` and `sha` are set, **`sha` is the effective pin**. `strict: true` (default) means
`plugin.json` is authoritative and the entry supplements it; `strict: false` means the **entry is
the entire definition** (which is why `rust-analyzer-lsp` / `swift-lsp` ship no manifest at all). So
to know what a plugin provides, ccstack must read the entry **and** the manifest and apply `strict`.

## How the data is structured and exposed

### On-disk shape — real records

`marketingskills` — the minimal self-hosted single-plugin catalog, the shape the truth repo uses:

```json
{
  "name": "marketingskills",
  "owner": { "name": "Corey Haines", "url": "https://corey.co" },
  "metadata": { "description": "Marketing skills for AI agents …", "version": "2.5.1" },
  "plugins": [ { "name": "marketing-skills", "description": "…", "source": "./" } ]
}
```

`known_marketplaces.json` — a flat map, **no `version` wrapper** (unlike `installed_plugins.json`):

```json
{
  "claude-plugins-official": {
    "source": { "source": "github", "repo": "anthropics/claude-plugins-official" },
    "installLocation": "/Users/maverick/.claude/plugins/marketplaces/claude-plugins-official",
    "lastUpdated": "2026-07-20T13:17:43.439Z"
  },
  "compound-engineering-plugin": {
    "source": { "source": "git", "url": "https://github.com/EveryInc/…​.git" },
    "installLocation": "…", "lastUpdated": "2026-06-19T13:10:43.036Z"
  }
}
```

`blocklist.json` — a remote kill switch ccstack reads and **never writes**; `text` is **untrusted
remote content** (render, never act on it), `reason` is not a closed enum:

```json
{ "fetchedAt": "2026-04-06T…", "plugins": [
    { "plugin": "code-review@claude-plugins-official", "reason": "just-a-test", "text": "…" } ] }
```

**Three different encodings of "source" exist** — the nested `{"source": {...}}` form
(`known_marketplaces.json`, `extraKnownMarketplaces`), the flattened hoisted form
(`marketplace list --json`), and the plugin-entry form which uses **different type names**
(`"git"` for a marketplace source vs `"url"` for the equivalent plugin source). ccstack needs one
internal normalized source type with adapters for all three; do not share one enum between
marketplace and plugin sources.

### ccstack's type model

`extraKnownMarketplaces` is a **settings key**, so it resolves through
`app/server/src/core/effective-config.ts` as an **`open-map-deep-merge`** key (per-marketplace deep
merge, higher tier wins per key — the same class as `enabledPlugins`). The runtime stores
(`known_marketplaces.json`, `blocklist.json`, the catalog cache) are **runtime state, read-only** —
the truth-repo marketplace catalog file itself is `EditableConfig` (ccstack writes it), but the
`~/.claude/plugins/` clones and caches are Claude Code's derived state and must never be written.

### HTTP surface

`GET /api/marketplaces` joins the declaration and runtime stores and surfaces
declared-but-not-registered drift. Operation preview/apply routes mutate only the selected
`extraKnownMarketplaces` declaration through minimal JSON edits. They deliberately do **not**
shell out for marketplace lifecycle operations.

## How ccstack handles it

- **Tier:** Editable config for the `extraKnownMarketplaces` declaration and the truth-repo catalog;
  read-only runtime for the registration/clone/blocklist stores.
- **Effect timing:** **reload** — `extraKnownMarketplaces` and plugin enablement need
  `/reload-plugins` or a new session, not live.
- **Toggle:** declaring a marketplace is a one-key `extraKnownMarketplaces` write; the plugins it
  offers are toggled via `enabledPlugins` (see [plugins](plugins.md)).
- **Reads:** union `extraKnownMarketplaces` (declaration) with `known_marketplaces.json`
  (registration) and any `CLAUDE_CODE_PLUGIN_SEED_DIR`; read `description`/`version` from both top
  level and `metadata`; read the entry **and** manifest and apply `strict`; read `blocklist.json`
  and surface `reason`/`text`.
- **Writes:** write `extraKnownMarketplaces` and the truth-repo catalog through W1. Materializing is
  **not** just a file write — a local marketplace does **not** auto-update.

### The materialize sequence (local marketplaces do not auto-update)

Editing the truth repo changes neither the registered clone nor the installed plugin cache. The
required sequence: write files → `claude plugin marketplace update <name>` (refresh catalog) →
`claude plugin update <plugin>@<name>` (re-copy into cache) → `/reload-plugins` or new session →
**diff the cache against the truth repo to confirm the copy happened**. Never report "applied"
without that post-check. **Keep the truth repo a git repo** (a non-git dir forces
`version: "unknown"`), and **omit `version`** so the commit SHA is the version — but verify
empirically, because relative-path sources were observed resolving to `"unknown"` (two `unknown`
states compare equal, so updates may be skipped).

## Honest constraints

- **`marketplace remove` uninstalls plugins.** Removing a marketplace from its *last* scope
  uninstalls every plugin installed from it. ccstack must show the full blast radius in the dry-run
  and prefer `update` to refresh. `remove`/`update` both fail against a seed-managed marketplace.
- **Claude Code rewrites `enabledPlugins` keys underneath the app** via `renames` (the live
  official catalog has 5 rename entries). The settings watcher must treat key renames as expected
  external mutation, not a conflict. Never edit a shipped plugin `name` in place — use `displayName`
  or `renames`.
- **`blocklist.json` is remotely fetched**, so a plugin can become blocked with **no local file
  change** — a drift source unrelated to the user's config. Read it, never write it, block install/
  enable for a listed plugin, and treat `text` as untrusted.
- **Managed lockdown can disable the whole strategy.** If `strictKnownMarketplaces` is `[]` or
  excludes the truth-repo path (managed-settings only), self-hosting is unavailable — say so plainly
  at startup, not at apply time. A `pathPattern` allowlist entry is how an admin would permit it.
- **`CLAUDE_CODE_PLUGIN_SEED_DIR` overrides user marketplaces at each startup** — seed entries
  overwrite matching user config every launch. Detect it and mark seed entries read-only, or ccstack
  will offer edits that get silently reverted.
- **Marketplace state is per-user, shared across worktrees** — no per-worktree isolation
  (relevant given the owner's one-worktree-per-agent rule).
- **Never write credentials.** The private-marketplace git-URL-rewrite recipe stores a token in
  plaintext in gitconfig — surface it as a copy-paste command with its warning, never automate it.
- **Undocumented shapes are live:** `commit` alongside `sha` on `github` sources (different values,
  precedence unknown — display both); `path` on `url` sources; `owner.url`; and both `blocklist.json`
  and `plugin-catalog-cache.json` are entirely undocumented. Preserve, don't normalize away.

## Build status

**Built for declaration and registry management.** `core/marketplaces.ts`, the marketplace
operation routes, and the Marketplaces screen join user/project declarations with the installed
registry, surface drift and source metadata, and support reviewed add/edit/remove changes without
rewriting unrelated settings.

Runtime register, update, and unregister operations remain Claude CLI actions; ccstack does not
silently run those broader lifecycle commands from a declaration edit.

## Source

`docs/formats/marketplaces.md` (§2 schema, §3 entries + source types, §4 the self-hosting/truth-repo
flow, §5 the CLI, §6 renames, §7 trust/blocklist/seeding, §8 doc-vs-reality). Cross-refs:
`plugins.md`, `settings.md` §3.5 (`extraKnownMarketplaces`), `effective-config.ts`
(`open-map-deep-merge`), D3, D7 (stale-key → Audit).

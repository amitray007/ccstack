# Format reference — Marketplaces

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: official docs + the 5 real marketplaces under
> `/Users/maverick/.claude/plugins/marketplaces/` (including the 257-entry
> `anthropics/claude-plugins-official`) + non-mutating `claude plugin marketplace` probes.
> **Where docs and reality disagree, reality is recorded and called out in §8.**
>
> Companion doc: `docs/formats/plugins.md`. This file supersedes the marketplace half of
> §5 of `docs/cc-surface-facts.md`.

Doc sources:
- https://code.claude.com/docs/en/plugin-marketplaces (primary)
- https://code.claude.com/docs/en/plugins-reference
- https://code.claude.com/docs/en/discover-plugins
- https://code.claude.com/docs/en/settings

---

## 1. What a marketplace is

A marketplace is a **catalog** — a `marketplace.json` listing plugins and where to fetch
each one. It provides discovery, version tracking, and updates. It is not a registry
service; it is one JSON file in a git repo (or on disk, or at a URL).

Two concepts that are constantly conflated and must not be:

| | **Marketplace source** | **Plugin source** |
|---|---|---|
| Points at | the `marketplace.json` catalog itself | one individual plugin |
| Set by | `/plugin marketplace add`, or `extraKnownMarketplaces` | the `source` field of a plugin entry inside `marketplace.json` |
| Supports `ref` | yes | yes |
| Supports `sha` | **no** | yes |

A marketplace at `acme-corp/plugin-catalog` can list a plugin fetched from
`acme-corp/code-formatter`. They are pinned independently.

### 1.1 Canonical location

`.claude-plugin/marketplace.json` at the repository root. All 5 real marketplaces on this
machine use exactly this path:

```
/Users/maverick/.claude/plugins/marketplaces/claude-plugins-official/.claude-plugin/marketplace.json
/Users/maverick/.claude/plugins/marketplaces/compound-engineering-plugin/.claude-plugin/marketplace.json
/Users/maverick/.claude/plugins/marketplaces/impeccable/.claude-plugin/marketplace.json
/Users/maverick/.claude/plugins/marketplaces/marketingskills/.claude-plugin/marketplace.json
/Users/maverick/.claude/plugins/marketplaces/shopify-ai-toolkit/.claude-plugin/marketplace.json
```

Two repos also ship sibling catalogs for other harnesses —
`compound-engineering-plugin/.cursor-plugin/marketplace.json` and
`shopify-ai-toolkit/.cursor-plugin/marketplace.json`. **ccstack must glob for
`.claude-plugin/marketplace.json` specifically**, not `**/marketplace.json`, or it will
pick up Cursor catalogs.

---

## 2. `marketplace.json` — full schema

### 2.1 Top-level fields

| Field | Type | Req | Semantics |
|---|---|:--:|---|
| `name` | string | **yes** | Marketplace identifier, kebab-case, no spaces. **Public-facing** — users type it as `plugin@name`. **One marketplace per name per user**; adding a second with the same name *replaces* the first. |
| `owner` | object | **yes** | `{name (req), email?}`. Also observed with `url` in the wild. |
| `plugins` | array | **yes** | List of plugin entries. §3. |
| `$schema` | string | no | Editor autocomplete. **Ignored at load time.** |
| `description` | string | no | Brief description. |
| `version` | string | no | Manifest version. |
| `metadata.pluginRoot` | string | no | Base directory prepended to relative plugin sources — `"./plugins"` lets entries write `"source": "formatter"`. |
| `allowCrossMarketplaceDependenciesOn` | array | no | Other marketplaces whose plugins this one's plugins may depend on. Dependencies from unlisted marketplaces are **blocked at install**. |
| `renames` | object | no | Map former plugin `name` → current name, or `null` if removed. v2.1.193+. §6. |

`description` and `version` are **also accepted under `metadata`** for backward
compatibility — and that is what real marketplaces actually do (§2.3).

**Reserved names.** These cannot be used by third parties:
`claude-code-marketplace`, `claude-code-plugins`, `claude-plugins-official`,
`claude-plugins-community`, `claude-community`, `anthropic-marketplace`,
`anthropic-plugins`, `agent-skills`, `anthropic-agent-skills`, `knowledge-work-plugins`,
`life-sciences`, `claude-for-legal`, `claude-for-financial-services`,
`financial-services-plugins`, `first-party-plugins`, `healthcare`. Names impersonating
official sources (`official-claude-plugins`, `anthropic-plugins-v2`) are also blocked.

Reserved names are **re-checked on every load, not just on add**. A marketplace registered
under a name that later became reserved **stops loading** and reports "registered from an
untrusted source". A third-party marketplace hit by a newly reserved name loads again once
re-added under a different name. Before v2.1.205, `first-party-plugins` and `healthcare`
weren't reserved and an already-registered marketplace kept loading.

> **ccstack must validate its own marketplace name against this list before materializing
> anything** — and re-validate on each run, since the list grows. A name collision is a
> silent total failure of the truth repo.

### 2.2 Owner fields

| Field | Type | Req |
|---|---|:--:|
| `name` | string | yes |
| `email` | string | no |

Real corpus also uses `url` (`compound-engineering-plugin`, `marketingskills`) — accepted,
undocumented.

### 2.3 Real top-level shapes, all 5 marketplaces

| Marketplace | Top-level keys | Entries |
|---|---|---:|
| `claude-plugins-official` | `$schema`, `name`, `description`, `owner`, `renames`, `plugins` | 257 |
| `compound-engineering-plugin` | `name`, `owner`, `metadata`, `plugins` | 1 |
| `impeccable` | `$schema`, `name`, `metadata`, `owner`, `plugins` | 1 |
| `marketingskills` | `name`, `owner`, `metadata`, `plugins` | 1 |
| `shopify-ai-toolkit` | `name`, `owner`, `metadata`, `plugins` | 1 |

**4 of 5 use `metadata.description` rather than top-level `description`.** The one that
uses top-level is Anthropic's own. Parsers must read both:
`description ?? metadata?.description`, same for `version`.

`marketingskills` — minimal real marketplace, and the model for a self-hosted single-plugin
catalog (`/Users/maverick/.claude/plugins/marketplaces/marketingskills/.claude-plugin/marketplace.json`):
```json
{
  "name": "marketingskills",
  "owner": { "name": "Corey Haines", "url": "https://corey.co" },
  "metadata": {
    "description": "Marketing skills for AI agents — conversion optimization, copywriting, SEO, paid ads, and growth",
    "version": "2.5.1",
    "repository": "https://github.com/coreyhaines31/marketingskills"
  },
  "plugins": [
    { "name": "marketing-skills",
      "description": "45 marketing skills for technical marketers and founders: …",
      "source": "./" }
  ]
}
```
Three fields in the entry. `"source": "./"` — the marketplace repo **is** the plugin. This
is exactly the shape ccstack's truth repo will use (§4).

`claude-plugins-official` header:
```json
{
  "$schema": "https://anthropic.com/claude-code/marketplace.schema.json",
  "name": "claude-plugins-official",
  "description": "Directory of popular Claude Code extensions …",
  "owner": { "name": "Anthropic", "email": "support@anthropic.com" },
  "renames": {
    "adlc": "agentforce-adlc",
    "airwallex": "airwallex-agentos",
    "convex-backend": "convex",
    "vals": "valtown",
    "wordpress.com": "build-with-wordpress"
  },
  "plugins": [ … 257 entries … ]
}
```

---

## 3. Plugin entries

Each entry may include **any field from the plugin manifest schema** (`description`,
`version`, `author`, `commands`, `hooks`, …) plus marketplace-specific fields: `source`,
`category`, `tags`, `strict`, `relevance`.

### 3.1 Required

| Field | Type | Description |
|---|---|---|
| `name` | string | Plugin identifier, kebab-case. **Public-facing** — this is what `enabledPlugins` keys, overriding `plugin.json`'s `name` when they differ. |
| `source` | string\|object | Where to fetch the plugin. §3.4. |

### 3.2 Optional — metadata

| Field | Type | Description |
|---|---|---|
| `displayName` | string | UI label; falls back to `name`. Not used for namespacing/lookup. v2.1.143+. |
| `description` | string | Brief description. |
| `version` | string | Pins the plugin. Omit to fall back to commit SHA. **`plugin.json` wins if both set.** |
| `author` | object | `{name (req), email?}`; `url` also seen. |
| `homepage` | string | |
| `repository` | string | |
| `license` | string | SPDX identifier. |
| `keywords` | array | |
| `category` | string | |
| `tags` | array | |
| `strict` | boolean | Default `true`. §3.5. |
| `relevance` | object | Suggestion signals. **Takes effect only for marketplaces an admin allowlists in managed settings.** v2.1.152+. |
| `defaultEnabled` | boolean | Default `true`. Set `false` to install disabled. **Takes precedence over `plugin.json`'s.** v2.1.154+. |

### 3.3 Optional — component configuration

| Field | Type |
|---|---|
| `skills` | string\|array |
| `commands` | string\|array |
| `agents` | string\|array |
| `hooks` | string\|object |
| `mcpServers` | string\|object |
| `lspServers` | string\|object |

**Entry key frequency across the 257 official entries** (the best available sample):

| Count | Key | Types |
|---:|---|---|
| 257 | `name` | string |
| 257 | `description` | string |
| 257 | `source` | **dict \| str** |
| 243 | `category` | string |
| 241 | `homepage` | string |
| 172 | `author` | object |
| 15 | `strict` | bool |
| 14 | `version` | string |
| 12 | `lspServers` | object |
| 4 | `skills` | array |
| 3 | `tags` | array |
| 2 | `displayName` | string |
| 1 | `keywords` | array |

**243 of 257 entries carry no `version`** — the ecosystem overwhelmingly versions by commit
SHA. **15 use `strict: false`.** No entry uses `defaultEnabled` or `relevance`.

### 3.4 Plugin source types

| Source | Type | Fields | Notes |
|---|---|---|---|
| Relative path | `string`, e.g. `"./my-plugin"` | — | Local dir within the marketplace repo. **Must start with `./`.** Resolved relative to the **marketplace root**, not `.claude-plugin/`. |
| `github` | object | `repo`, `ref?`, `sha?` | `owner/repo` format |
| `url` | object | `url`, `ref?`, `sha?` | Git URL. `.git` suffix optional (Azure DevOps / CodeCommit work) |
| `git-subdir` | object | `url`, `path`, `ref?`, `sha?` | Subdir in a git repo; **sparse partial clone** |
| `npm` | object | `package`, `version?`, `registry?` | Installed via `npm install` |

**When both `ref` and `sha` are set, `sha` is the effective pin.** On GitHub/GitLab/
Bitbucket install succeeds even if the `ref` branch was deleted, as long as the commit is
reachable. Some servers (AWS CodeCommit) can't fetch by SHA — there `ref` must still exist.

**Observed distribution across the 257 official entries:**

| Count | Source type | Observed key sets |
|---:|---|---|
| 131 | `url` | `{source,url,sha}` ×126; **`{source,url,path,sha}` ×5** |
| 72 | `git-subdir` | `{source,url,path,ref,sha}` ×71; `{source,url,path,sha}` ×1 |
| 52 | relative-path string | — |
| 2 | `github` | **`{source,repo,commit,sha}`** ×2 |

Two undocumented shapes are live here — `url`+`path`, and `commit` alongside `sha` on
`github`. See §8.

Examples, verbatim from the official marketplace:
```json
{ "name": "42crunch-api-security-testing",
  "source": { "source": "git-subdir",
              "url": "https://github.com/42Crunch-AI/claude-plugins.git",
              "path": "plugins/api-security-testing",
              "ref": "v1.5.5",
              "sha": "30287f5e3f122a646d1ac5ca3ab96e130c52a3ad" } }

{ "name": "agent-sdk-dev", "source": "./plugins/agent-sdk-dev" }

{ "name": "agentforce-adlc",
  "source": { "source": "url",
              "url": "https://github.com/SalesforceAIResearch/agentforce-adlc.git",
              "sha": "3d70dc3e2188c6cbb536422ef2bc1b52a1f53c2f" } }

{ "name": "fullstory",
  "source": { "source": "github", "repo": "fullstorydev/fullstory-skills",
              "commit": "1ec5865e7ab1449f9a0859d164c4b6a8c53b6e2f",
              "sha": "b20614e2d08d7a7c70775bb62b5af640f60b024b" } }
```

**Relative paths and URL-based marketplaces don't mix.** Relative sources resolve against
a *local copy* of the marketplace, so they work for git and local-directory marketplace
sources. If users add the marketplace via a **direct URL to `marketplace.json`**, only
that one file is downloaded and **relative paths will not resolve**. For URL distribution,
use `github`, `npm`, or git URL plugin sources.

**Shared-`skills/` disambiguation.** When several entries share one `skills/` folder at
the marketplace root (`source: "./"`), list specific subdirectories so each entry loads
only its own:
```json
"source": "./",
"skills": ["./skills/code-review", "./skills/docs"]
```
With a marketplace-root `source`, the listed paths are **the complete set** for that entry
and other directories in the shared folder don't load — this is the documented exception to
`skills` being additive. Listing `./skills/` itself keeps the full scan. If none of the
listed paths exist, the default scan runs instead. Four official entries use this
(`amd-skills`, `box`, `learn-with-coursera`, `netsuite-suitecloud`).

### 3.5 `strict` mode

| Value | Behavior |
|---|---|
| `true` (default) | `plugin.json` is the authority. The marketplace entry may **supplement** it; both are merged. |
| `false` | The marketplace entry is **the entire definition**. If the plugin also has a `plugin.json` declaring components, that's a conflict and **the plugin fails to load**. |

`strict: false` is why two installed plugins on this machine have no manifest at all
(`rust-analyzer-lsp`, `swift-lsp` — see `plugins.md` §11.2). Their entry:
```json
{ "name": "clangd-lsp",
  "description": "C/C++ language server (clangd) for code intelligence",
  "version": "1.0.0",
  "author": { "name": "Anthropic", "email": "support@anthropic.com" },
  "source": "./plugins/clangd-lsp",
  "category": "development",
  "strict": false,
  "lspServers": {
    "clangd": { "command": "clangd", "args": ["--background-index"],
      "extensionToLanguage": { ".c": "c", ".h": "c", ".cpp": "cpp", ".cc": "cpp",
        ".cxx": "cpp", ".hpp": "cpp", ".hxx": "cpp", ".C": "cpp", ".H": "cpp" } } } }
```

> **ccstack consequence:** to know what a plugin actually provides you must read the
> marketplace entry **and** the manifest, and apply `strict` to decide which wins. Reading
> only the installed tree gives an empty inventory for 15 official plugins.

The error `Plugin my-plugin has conflicting manifests: both plugin.json and marketplace
entry specify components` means exactly this collision.

---

## 4. Self-hosting via a local path — the ccstack flow

### 4.1 Adding a local marketplace

```bash
claude plugin marketplace add ./my-marketplace     # local directory
claude plugin marketplace add /abs/path/to/repo    # absolute path
```
A URL **must include its scheme**. Since v2.1.196 a bare host like
`gitlab.example.com/team/plugins` is rejected with a message telling you to add `https://`
or use `./` for a local path. Earlier versions misread it as a GitHub repo and failed at
clone time with a confusing not-found error.

**On `file:///`:** the doc's canonical local forms are a **directory path** (`./x`,
`/abs/x`) and a **remote URL to the JSON file**. `strictKnownMarketplaces` has a dedicated
`pathPattern` source type for "filesystem-based marketplaces", confirming local paths are a
first-class source class. A `file:///` URL pointing at `marketplace.json` is the
URL-to-a-file case and therefore inherits the **relative-path limitation in §3.4** — only
that file is fetched, so `"source": "./..."` entries will not resolve. **ccstack should use
a plain directory path, not `file:///`**, precisely so relative plugin sources work.

### 4.2 Does a local marketplace auto-update?

**No — a local path is still a registered source with a cached clone, and it needs an
explicit refresh.** `known_marketplaces.json` records `installLocation` under
`~/.claude/plugins/marketplaces/<name>/`, and plugins are **copied** into
`~/.claude/plugins/cache/` on install (`plugins.md` §6). Editing the truth repo therefore
changes **neither** the registered marketplace copy nor the installed plugin cache.

The required sequence after editing the truth repo:

```bash
claude plugin marketplace update <name>   # refresh the catalog from source
claude plugin update <plugin>@<name>      # re-copy the plugin into the cache; restart to apply
```
then `/reload-plugins` or a new session.

**And the version trap applies with full force.** If ccstack's `plugin.json` declares
`"version": "1.0.0"`, `claude plugin update` will report *already at the latest version*
and copy nothing, no matter what changed on disk — because version is the cache key.

> **Recommendation for the truth repo:** **omit `version` from both `plugin.json` and the
> marketplace entry** so the commit SHA is the version and every commit is a new version.
> But note the §8.1 caveat: relative-path sources in a git marketplace were observed
> resolving to `"unknown"` rather than a SHA on 2.1.215, and two states that both resolve
> to `unknown` compare equal — so updates may be skipped anyway. **ccstack must verify this
> empirically against its own repo before relying on either strategy**, and until then
> should treat "materialize" as *write files + explicitly re-run marketplace update +
> plugin update*, then **diff the cache against the truth repo to confirm the copy actually
> happened**. Never report "applied" without that post-check.

Also note: if the truth repo is **not a git repository**, the version resolves to
`"unknown"` by the documented ladder (step 4: "local directories not inside a git repo").
Since the design already commits to git for all versioning/undo, the repo will be a git
repo — keep it that way, it is load-bearing here.

### 4.3 Worktree caveat

> "If you use a local `directory` or `file` source with a relative path, the path resolves
> against your repository's **main checkout**. When you run Claude Code from a git
> worktree, the path still points at the main checkout, so all worktrees share the same
> marketplace location. Marketplace state is stored **once per user** in
> `~/.claude/plugins/known_marketplaces.json`, not per project."

Given the operating manual's one-worktree-per-agent rule, this matters: parallel worktrees
**share one marketplace registration**. ccstack must not assume per-worktree isolation of
marketplace state.

### 4.4 Declaring the marketplace in settings

To make a marketplace available without users running `add`, declare it in
`extraKnownMarketplaces` — at user, project, or managed scope:
```json
{
  "extraKnownMarketplaces": {
    "company-tools": { "source": { "source": "github", "repo": "your-org/claude-plugins" } }
  },
  "enabledPlugins": { "code-formatter@company-tools": true }
}
```
At project scope, team members are prompted to install when they trust the folder.

**Live corpus** — `/Users/maverick/.claude/settings.json`:
```json
"extraKnownMarketplaces": {
  "compound-engineering-plugin": { "source": { "source": "git",   "url": "https://github.com/EveryInc/compound-engineering-plugin.git" } },
  "impeccable":                  { "source": { "source": "github", "repo": "pbakaus/impeccable" } },
  "marketingskills":             { "source": { "source": "github", "repo": "coreyhaines31/marketingskills" } },
  "shopify-ai-toolkit":          { "source": { "source": "github", "repo": "Shopify/shopify-ai-toolkit" } }
}
```
**`claude-plugins-official` is deliberately absent** — it is built in. So
`extraKnownMarketplaces` is *not* a complete list of known marketplaces, and ccstack must
union it with `known_marketplaces.json` (which does include the official one) and with any
seed dir. Deriving the marketplace list from settings alone under-reports.

Note also `"source": "git"` here vs the documented plugin-source name `"url"` — see §8.3.

### 4.5 `known_marketplaces.json` — runtime state

`/Users/maverick/.claude/plugins/known_marketplaces.json` — a flat map, **no `version`
wrapper** (unlike `installed_plugins.json`):
```json
{
  "claude-plugins-official": {
    "source": { "source": "github", "repo": "anthropics/claude-plugins-official" },
    "installLocation": "/Users/maverick/.claude/plugins/marketplaces/claude-plugins-official",
    "lastUpdated": "2026-07-20T13:17:43.439Z"
  },
  "compound-engineering-plugin": {
    "source": { "source": "git", "url": "https://github.com/EveryInc/compound-engineering-plugin.git" },
    "installLocation": "/Users/maverick/.claude/plugins/marketplaces/compound-engineering-plugin",
    "lastUpdated": "2026-06-19T13:10:43.036Z"
  }
}
```

| Field | Type | Semantics |
|---|---|---|
| `source` | object | Marketplace source (`github`+`repo`, or `git`+`url`) |
| `installLocation` | string (abs) | Local clone at `~/.claude/plugins/marketplaces/<name>` |
| `lastUpdated` | ISO 8601 | Last successful refresh |

This is **per-user state, not per-project**. It is the authoritative list of what is
actually registered; `extraKnownMarketplaces` is the *declaration*. ccstack should diff the
two and surface declared-but-not-registered as drift.

### 4.6 Modeling the ccstack repo as its own marketplace

Concretely, the ccstack truth repo becomes:

```
ccstack/
├── .claude-plugin/
│   └── marketplace.json          # name: something NOT reserved (§2.1); owner; plugins[]
├── plugins/
│   └── <plugin-name>/
│       ├── .claude-plugin/plugin.json   # name only; NO version (SHA-versioned)
│       ├── skills/<name>/SKILL.md
│       ├── agents/*.md
│       └── hooks/hooks.json
├── settings/
└── app/
```
with entries `{"name": "<plugin-name>", "source": "./plugins/<plugin-name>", "description": …}`.

Design notes:
- **Use `metadata.pluginRoot: "./plugins"`** to shorten sources to `"source": "<name>"`,
  matching the majority-real pattern — optional but tidy.
- **Prefer many small plugins over one monolith** if per-plugin enable/disable granularity
  matters, since for *plugin-provided* skills **enablement is per plugin, not per skill**:
  `skillOverrides` (see `skills.md` §9.1) is the native per-skill toggle in 2.1.215 but it
  does **not** apply to plugin skills. So for anything shipped inside a plugin, plugin
  granularity **is** the toggle granularity — a product decision, not a packaging detail.
  (Personal/project skills are individually toggleable via `skillOverrides`.)
- **Set `strict: true` (the default)** and keep `plugin.json` authoritative, so the plugin
  is portable if ever published elsewhere.
- **Never reuse a `name`** once shipped — it keys `enabledPlugins` and `pluginConfigs`.
  Use `displayName` to change the label; use `renames` if a rename is unavoidable (§6).
- Run `claude plugin validate .` in CI with `--strict`.

---

## 5. `claude plugin marketplace` CLI, 2.1.215

| Subcommand | Mutating? | Options |
|---|:--:|---|
| `list` | **read-only** | `--json` |
| `add <source>` | mutating (clones, writes settings) | `--scope user\|project\|local` (default `user`), `--sparse <paths...>` |
| `remove\|rm <name>` | **destructive** | `--scope user\|project\|local`; omit to remove from **every** scope |
| `update [name]` | mutating (network) | none; updates **all** when `name` omitted |

There is **no `info` subcommand** (verified — `marketplace info --help` falls back to the
group help).

**`add` argument forms:** GitHub `owner/repo` shorthand, git URL, remote URL to a
`marketplace.json`, or a local directory path. Pin with `@ref` on GitHub shorthand or
`#ref` on a git URL:
```bash
claude plugin marketplace add acme-corp/claude-plugins
claude plugin marketplace add acme-corp/claude-plugins@v2.0
claude plugin marketplace add https://gitlab.example.com/team/plugins.git
claude plugin marketplace add https://example.com/marketplace.json
claude plugin marketplace add ./my-marketplace
claude plugin marketplace add acme-corp/monorepo --sparse .claude-plugin plugins
```

> **`remove` is the dangerous one.** *"Removing a marketplace from its last remaining
> scope also uninstalls any plugins you installed from it."* With `--scope` given, only
> that scope's declaration is removed and shared state/cache/plugin data survive **if the
> marketplace is still declared in another scope**. ccstack must show the full blast radius
> — every plugin that would be uninstalled — in the dry-run before ever offering this.
> To refresh without losing plugins, use `update`.

**`update`** refreshes from source; a marketplace added with a `ref` updates to the latest
commit **of that ref**, not the default branch. `remove` and `update` both **fail** against
a seed-managed marketplace.

**`marketplace list --json` output shape** (verified live):
```json
[
  { "name": "claude-plugins-official",
    "source": "github",
    "repo": "anthropics/claude-plugins-official",
    "installLocation": "/Users/maverick/.claude/plugins/marketplaces/claude-plugins-official" },
  { "name": "compound-engineering-plugin",
    "source": "git",
    "url": "https://github.com/EveryInc/compound-engineering-plugin.git",
    "installLocation": "/Users/maverick/.claude/plugins/marketplaces/compound-engineering-plugin" }
]
```
`source` is **flattened to a string** and source-specific fields are hoisted to the top
level — a different shape from the nested `{"source": {...}}` in both
`known_marketplaces.json` and `extraKnownMarketplaces`. **Three different encodings of the
same concept.** ccstack needs one internal normalized source type with adapters for all
three; `ref` appears here only when the marketplace was added pinned. Note also that
`lastUpdated` is **not** in the CLI output — read `known_marketplaces.json` for freshness.

**Read-only commands ccstack may run freely:** `marketplace list [--json]`,
`claude plugin validate <path> [--strict]`. Everything else goes through the Errata gate.

Validation, verified live:
```
$ claude plugin validate ~/.claude/plugins/marketplaces/impeccable
Validating marketplace manifest: /Users/maverick/.claude/plugins/marketplaces/impeccable/.claude-plugin/marketplace.json
✔ Validation passed
```

---

## 6. `renames` — migration

```json
{ "name": "acme-tools",
  "owner": { "name": "Acme" },
  "plugins": [ { "name": "code-formatter", "source": "./plugins/code-formatter" } ],
  "renames": { "formatter": "code-formatter", "legacy-linter": null } }
```

A plugin's `name` is its stable identifier — users reference it in `enabledPlugins`,
`pluginConfigs`, and `/plugin install`. Changing it **breaks every existing install**. Use
`displayName` to change the UI label without breaking anything.

When a user starts with an old name in settings:
- **Points to a new name** → loads under the new name, one-line notice, and Claude Code
  **rewrites the old key to the new key in user, project, and local scopes** for both
  `enabledPlugins` and `pluginConfigs`.
- **`null`** → drops the key, notice says removed from the marketplace.
- **Remote source (`github`, `npm`)** → reports `plugin-cache-miss` after the rename; the
  user must run `/plugin install` once.

Treat `renames` as **append-only history**; keep old entries forever. Chains are followed,
so a second rename gets a second entry, never an edit to the first.
`claude plugin validate` rejects cycles and chains not terminating at `null` or a listed
name. Versions before v2.1.193 ignore `renames` and report `plugin-not-found`.

**Managed/policy settings are read-only**, so plugins enabled there can't be auto-rewritten
— the rename notice **recurs every session** until an admin updates the managed file. Same
for other read-only sources like `--add-dir`.

> **ccstack:** `enabledPlugins` keys can be **rewritten underneath the app by Claude Code
> itself**. A settings watcher must treat key renames as expected external mutation, not
> as user edits or conflicts. And `renames` is the correct mechanism for evolving the truth
> repo — never edit a shipped `name` in place. The live `claude-plugins-official` has 5
> such entries (§2.3).

---

## 7. Trust, security gates, and blocklist

### 7.1 Trust gates

- **Workspace trust** gates project `.claude/settings.json`, project-scope `@skills-dir`
  plugins, and project-declared marketplaces.
- Project-scope `@skills-dir` plugins: MCP servers get per-server approval, LSP servers
  need workspace trust, **monitors don't load at all**.
- Adding a marketplace registers a source that will be **cloned and executed from**.
  ccstack must present `marketplace add` as the trust decision it is, with the resolved
  source shown, never as a quiet background step.

### 7.2 `strictKnownMarketplaces` (managed settings only)

| Value | Behavior |
|---|---|
| Undefined (default) | No restrictions |
| Empty array `[]` | **Complete lockdown** — no new marketplaces |
| List of sources | Only exactly-matching marketplaces may be added |

Allowlist source forms: `{source:"github", repo, ref?, path?}`, `{source:"url", url}`,
`{source:"hostPattern", hostPattern:"<regex>"}`, `{source:"pathPattern", pathPattern:"<regex>"}`.

Checks run **before any network or filesystem operation**, on marketplace add and on plugin
install/update/refresh/auto-update. **A marketplace added before the policy was configured
stops being installable/updatable if its source no longer matches.** Same enforcement for
`blockedMarketplaces`.

Matching is **exact and does not normalize URLs** — a trailing slash, a `.git` suffix, or
`ssh://` vs `https://` are different values. Prefer `hostPattern` when a repo is reachable
by multiple URL forms. Because it lives in managed settings, users and projects **cannot
override it**.

`strictKnownMarketplaces` restricts but does not register; pair with
`extraKnownMarketplaces` in the same managed file to auto-provision.

Related managed keys: `disableSideloadFlags` (rejects `--plugin-dir`/`--plugin-url`-class
flags), `pluginSuggestionMarketplaces` (allowlists suggestion sources),
`blockedMarketplaces` (add `{"source": "skills-dir"}` to block `@skills-dir` plugins
entirely — which would also make `claude plugin init` fail before writing).

> **ccstack must detect a managed-settings lockdown and degrade gracefully.** If
> `strictKnownMarketplaces` is `[]` or excludes the truth repo's path, the entire
> self-hosted-marketplace strategy is unavailable and the app must say so plainly at
> startup rather than failing at apply time. A `pathPattern` entry is the form an admin
> would use to allow it.

### 7.3 `blocklist.json`

`/Users/maverick/.claude/plugins/blocklist.json` (mode `-rw-------`):
```json
{
  "fetchedAt": "2026-04-06T09:40:45.056Z",
  "plugins": [
    { "plugin": "code-review@claude-plugins-official",
      "added_at": "2026-02-11T03:16:31.424Z",
      "reason": "just-a-test",
      "text": "This is a test #5" },
    { "plugin": "fizz@testmkt-marketplace",
      "added_at": "2026-02-12T00:00:00.000Z",
      "reason": "security",
      "text": "this is a security test" }
  ]
}
```

| Field | Type | Semantics |
|---|---|---|
| `fetchedAt` | ISO 8601 | When the blocklist was last fetched (it is **remotely sourced**) |
| `plugins[].plugin` | string | Qualified `plugin@marketplace` id |
| `plugins[].added_at` | ISO 8601 | When the entry was added upstream |
| `plugins[].reason` | string | Category — `security`, and here `just-a-test` |
| `plugins[].text` | string | Human-readable explanation |

**This file is entirely undocumented.** Both live entries are self-described tests, so this
is a fetched-and-cached remote kill switch, not user config.

> **ccstack must read it and must never write it.** A blocked plugin should be rendered
> with its `reason`/`text` surfaced prominently, and the app must not offer to install or
> enable one. Because it is remotely fetched, a plugin can become blocked **without any
> local change** — a drift source that has nothing to do with the user's files. Note
> `reason` is not a closed enum (`just-a-test` proves it); treat it as a display string,
> and treat `text` as **untrusted remote content** — render it, never act on it.

### 7.4 `plugin-catalog-cache.json`

`/Users/maverick/.claude/plugins/plugin-catalog-cache.json` — 366 KB, mode `-rw-------`,
also undocumented:
```
{ "version": <int>, "fetchedAt": <ISO8601>,
  "catalog": { "generated_at", "installs_generated_at", "marketplace_sha", "models", "plugins" } }
```
A cached remote discovery catalog with install-count and model metadata. Read-only for
ccstack; useful if the app ever shows popularity signals. Do not treat it as truth about
what is installed locally.

### 7.5 Private marketplaces

Manual install/update uses your existing **git credential helpers** (`gh auth login`,
macOS Keychain, `git-credential-store`); SSH works if the host is in `known_hosts` and the
key is in `ssh-agent` (Claude Code suppresses interactive SSH prompts). GitHub `owner/repo`
shorthand **clones over SSH by default**; `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1` switches to
HTTPS.

**Background auto-updates behave differently and this bites people:** the background
refresh **disables git credential helpers** for its `git pull`, so HTTPS auth to private
repos fails even when a helper is configured. SSH remotes are unaffected. On failure Claude
Code **deletes and re-clones** the marketplace — the re-clone does use stored credentials
but can time out on large repos, so private-marketplace auto-updates fail intermittently.

Mitigations: `CLAUDE_CODE_PLUGIN_KEEP_MARKETPLACE_ON_FAILURE=1` keeps the existing clone
instead of re-cloning; configure a credential helper (`gh auth setup-git`); or set a
scoped global git URL rewrite so the background pull authenticates directly:
```bash
git config --global url."https://x-access-token:YOUR_TOKEN@github.com/acme-corp/plugins".insteadOf "https://github.com/acme-corp/plugins"
```
| Provider | Rewritten URL form |
|---|---|
| GitHub | `https://x-access-token:TOKEN@github.com/org/repo` |
| GitLab | `https://oauth2:TOKEN@gitlab.com/org/repo` |
| Bitbucket | `https://x-token-auth:TOKEN@bitbucket.org/org/repo` |

**Scope the rewrite to the repo or org path** — a host-only base applies to every fetch and
push to that host and overrides normal credentials. The token is stored **in plaintext** in
gitconfig; use read-only tokens. Setting `GITHUB_TOKEN` alone does nothing — tokens take
effect only through a configured helper.

> This is a hazard ccstack should *surface*, not automate. Per the global operating manual,
> never write a token into a config file on the user's behalf. If ccstack ever offers this,
> it must be a copy-paste command shown to the user, with the plaintext-storage warning.

### 7.6 Seeding

`CLAUDE_CODE_PLUGIN_SEED_DIR` (colon-separated on Unix, semicolon on Windows) pre-populates
marketplaces and caches, mirroring `~/.claude/plugins`:
```
$CLAUDE_CODE_PLUGIN_SEED_DIR/
  known_marketplaces.json
  marketplaces/<name>/...
  cache/<marketplace>/<plugin>/<version>/...
```
Never written to; auto-updates disabled; **seed entries overwrite matching user config on
each startup**; located by probing at runtime rather than trusting stored paths; mutation
via `marketplace remove`/`update` fails. `CLAUDE_CODE_PLUGIN_CACHE_DIR` installs directly
into a seed path at build time. To opt out of a seed plugin use `/plugin disable`, not
marketplace removal.

If a seed dir is set, ccstack's view of "user's marketplaces" is **overridden at each
startup** — the app must read `CLAUDE_CODE_PLUGIN_SEED_DIR` and mark seed-sourced entries
read-only, or it will offer edits that get silently reverted next launch.

---

## 8. Doc-vs-reality discrepancies — read this section

1. **Relative-path sources resolve to `version: "unknown"`, not a commit SHA.** The
   documented ladder promotes the git commit SHA at step 3 for "relative-path sources in a
   git-hosted marketplace". Three live plugins from relative-path entries in the git-hosted
   official marketplace sit at `"unknown"` while carrying a `gitCommitSha`. **This directly
   threatens the ccstack self-hosting update path** — see `plugins.md` §7.2 and §4.2 above.
   **Verify empirically before relying on SHA-versioning the truth repo.**

2. **Undocumented `commit` field on `github` sources.** `fullstory` and `jfrog` carry both
   `commit` and `sha` with **different values**. Precedence unknown; display both.

3. **`"source": "git"` in marketplace sources.** `known_marketplaces.json`,
   `extraKnownMarketplaces`, and `marketplace list --json` all use `"git"` for
   `compound-engineering-plugin`, but the documented *plugin* source type for a git URL is
   `"url"`. **Marketplace sources and plugin sources use different type names for the same
   thing.** Do not share one enum between them.

4. **Undocumented `path` on `url` plugin sources** — 5 official entries use
   `{source:"url", url, path, sha}`; the docs give `path` only to `git-subdir`.

5. **`metadata.description`/`metadata.version` are the norm, not the fallback.** 4 of 5
   real marketplaces use the `metadata` form the docs call "backward compatibility".
   Read both.

6. **`owner.url` is used in the wild** but is not in the two-field owner table.

7. **`blocklist.json` and `plugin-catalog-cache.json` are completely undocumented** (§7.3,
   §7.4). Both are remotely fetched, both are mode `600`.

8. **No `marketplace info` subcommand**, despite being a natural guess.

9. **`marketplace list --json` uses a third source encoding** — flattened, with hoisted
   fields and no `lastUpdated` (§5).

10. **`extraKnownMarketplaces` is not a complete marketplace list** — the built-in
    `claude-plugins-official` is absent from it while present in
    `known_marketplaces.json` (§4.4).

11. **`claude plugin validate <path>` reports "Validating marketplace manifest"** even when
    aimed at a plugin cache directory (see `plugins.md` §11.6).

12. **cc-surface-facts.md §5 corrections.** It said "self-host via
    `claude plugin marketplace add file:///path`" — the real first-class local form is a
    **directory path**, and a `file:///` URL to `marketplace.json` breaks relative plugin
    sources (§4.1). It also omitted `git-subdir`, `npm`, and `url` source types, `strict`,
    `renames`, the blocklist, and the fact that `marketplace remove` uninstalls plugins.

---

## 9. Implications for how ccstack must be built

- **Glob `.claude-plugin/marketplace.json` exactly** — sibling `.cursor-plugin/` catalogs
  exist in real repos (§1.1).
- **Normalize three source encodings** into one internal type: nested
  `known_marketplaces.json`/`extraKnownMarketplaces` form, flattened
  `marketplace list --json` form, and the plugin-entry `source` form — which uses
  **different type names** (`git` vs `url`) (§8.3).
- **Read `description`/`version` from both top level and `metadata`** (§2.3).
- **Read the marketplace entry, not just the manifest**, and apply `strict` — 15 official
  plugins are defined entirely by their entry (§3.5).
- **Validate ccstack's marketplace name against the reserved list on every run**; the list
  grows and a collision silently stops the marketplace loading (§2.1).
- **Local marketplaces do NOT auto-update.** Materialize = write files → `marketplace
  update` → `plugin update` → **diff cache against truth repo to confirm** → report the
  reload/restart requirement. Never report "applied" without the post-check (§4.2).
- **Keep the truth repo a git repo** — a non-git local dir forces `version: "unknown"`
  (§4.2).
- **Choose plugin granularity as a product decision**: for plugin-provided skills,
  enablement is per plugin (`skillOverrides` does not reach into plugins), so plugin
  boundaries *are* the toggle granularity (§4.6).
- **Never edit a shipped plugin `name`; use `displayName`, or `renames` for real
  renames** (§6).
- **Expect Claude Code to rewrite `enabledPlugins` keys underneath the app** via
  `renames`; the settings watcher must not treat that as a conflict (§6).
- **`marketplace remove` uninstalls plugins.** Show the full blast radius in the dry-run
  (§5).
- **Read `blocklist.json`; never write it.** Surface `reason`/`text`, block install/enable
  actions, treat `text` as untrusted remote content, and expect blocked-ness to change with
  no local file change (§7.3).
- **Detect managed lockdown** (`strictKnownMarketplaces`) at startup and say plainly if
  self-hosting is unavailable, rather than failing at apply time (§7.2).
- **Detect `CLAUDE_CODE_PLUGIN_SEED_DIR`** and mark seed entries read-only (§7.6).
- **Never write credentials.** Surface the private-marketplace git-rewrite recipe as a
  copy-paste command with its plaintext warning (§7.5).
- **Marketplace state is per-user, shared across worktrees** — no per-worktree isolation
  (§4.3).

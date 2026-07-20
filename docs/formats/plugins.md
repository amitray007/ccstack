# Format reference — Plugins

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: official docs + the live corpus under `/Users/maverick/.claude/plugins/`
> (5 marketplaces, 11 install records, 58 real `plugin.json` files) + non-mutating
> `claude plugin …` CLI probes. **Where docs and reality disagree, reality is recorded
> and the discrepancy is called out in §11.**
>
> Companion doc: `docs/formats/marketplaces.md`. This file supersedes §5 of
> `docs/cc-surface-facts.md`.

Doc sources:
- https://code.claude.com/docs/en/plugins-reference (primary; schema + CLI)
- https://code.claude.com/docs/en/plugins (tutorial)
- https://code.claude.com/docs/en/plugin-marketplaces (distribution)
- https://code.claude.com/docs/en/settings (scopes, `enabledPlugins`)

---

## 1. What a plugin is

A plugin is a self-contained directory of components that extends Claude Code.
Components: **skills, agents, commands, hooks, MCP servers, LSP servers, monitors,
themes, output styles, executables (`bin/`), and a limited `settings.json`**.

There are three distinct ways a plugin reaches a session:

| Delivery | Where it lives | Install record? | Identity |
|---|---|---|---|
| Marketplace install | copied into `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/` | yes, `installed_plugins.json` | `plugin@marketplace` |
| Skills-directory plugin | in place at `~/.claude/skills/<name>/` or `<cwd>/.claude/skills/<name>/` | **no** | `<name>@skills-dir` |
| Session sideload | `claude --plugin-dir <dir>` / `--plugin-url <url>` | **no** | session-only |

**This trichotomy is the single most important structural fact for ccstack.** A
plugin's presence in `enabledPlugins` does *not* imply an install record, and an
install record does not imply enablement. They are independent stores that ccstack
must join, not one source of truth. See §7.

### 1.1 Skills-directory plugins (`@skills-dir`)

Any folder under a skills directory containing `.claude-plugin/plugin.json` is loaded
as a plugin named `<name>@skills-dir` on the next session — no marketplace, no install
step, discovered in place rather than copied to the cache.

```
<skills-dir>/foo/SKILL.md                    → a plain skill named `foo`
<skills-dir>/foo/.claude-plugin/plugin.json  → a plugin `foo@skills-dir`
<plugin>/skills/bar/SKILL.md                 → a skill `bar` inside a plugin
```

| Skills directory | Scope | Loads |
|---|---|---|
| `~/.claude/skills/` | personal | in every project, unrestricted |
| `<cwd>/.claude/skills/` | project | only after the workspace trust dialog |

Project-scope `@skills-dir` plugins are restricted further: MCP servers go through
per-server approval, LSP servers require workspace trust, and **background monitors do
not load at all**. They also **do not walk up to the repo root** — launching from a
subdirectory misses a plugin at the repo root. Personal-scope has none of these limits.

`claude plugin init <name>` scaffolds exactly this shape at `~/.claude/skills/<name>/`.
There is no `uninstall` — delete the folder, or `claude plugin disable <name>@skills-dir`.

> **ccstack relevance:** `@skills-dir` is the cheapest possible path for ccstack's truth
> repo to materialize a plugin into a user's config — no marketplace, no clone, no cache.
> But it is *also* why a naive "list plugins" that reads only `installed_plugins.json`
> will silently miss an entire class. See §7.4.

---

## 2. `.claude-plugin/plugin.json` — full schema

**The manifest is optional.** With no manifest, Claude Code auto-discovers components in
default locations and derives the name from the directory name. `name` is the only
required field when a manifest is present.

`.claude-plugin/` holds **only** `plugin.json`. Every other directory (`skills/`,
`agents/`, `commands/`, `hooks/`, `themes/`, `monitors/`, `output-styles/`) must be at
the **plugin root**. Components nested inside `.claude-plugin/` are silently not found —
this is the single most common structural mistake.

### 2.1 Frequency count across all 58 real `plugin.json` on this machine

Counted over `~/.claude/plugins/cache/**/.claude-plugin/plugin.json` and
`~/.claude/plugins/marketplaces/**/.claude-plugin/plugin.json`:

| Count | Key | Observed types |
|---:|---|---|
| 58/58 | `name` | string |
| 54/58 | `description` | string |
| 49/58 | `author` | object |
| 28/58 | `version` | string |
| 12/58 | `keywords` | array |
| 11/58 | `homepage` | string |
| 9/58 | `repository` | string |
| 9/58 | `license` | string |
| 5/58 | `skills` | string |
| 2/58 | `commands` | array |
| 2/58 | `hooks` | **string \| array** |
| 2/58 | `mcpServers` | **object \| array** |
| 1/58 | `agents` | string |

**Reality check:** only `name` is universal. **30 of 58 real manifests carry no
`version`** — those plugins are versioned by git commit SHA (§8.3). No real manifest on
this machine uses `displayName`, `defaultEnabled`, `userConfig`, `channels`,
`dependencies`, `lspServers`, `outputStyles`, or `experimental.*`. **ccstack must treat
every field except `name` as absent-by-default and never render a manifest as though
missing keys were errors.**

### 2.2 Metadata fields

| Field | Type | Req | Semantics |
|---|---|:--:|---|
| `name` | string | **yes** | Unique identifier, kebab-case, no spaces. Used for namespacing (`plugin-dev:agent-creator`). **If the marketplace entry lists the plugin under a different name, the marketplace entry name is what `enabledPlugins` keys and `/plugin` use** — not this one. |
| `$schema` | string | no | JSON Schema URL for editors. **Ignored at load time.** |
| `displayName` | string | no | Human-readable label for `/plugin` UI. Falls back to `name`. May contain spaces/any casing. **Not used for namespacing or lookup.** v2.1.143+. |
| `version` | string | no | Semantic version. **Setting this pins the plugin** — users only get updates when the string changes. Omit to fall back to the git commit SHA. If also set in the marketplace entry, **`plugin.json` wins, silently**. |
| `description` | string | no | Brief purpose. |
| `author` | object | no | `{name, email?, url?}`. |
| `homepage` | string | no | Docs URL. |
| `repository` | string | no | Source URL. |
| `license` | string | no | SPDX identifier. |
| `keywords` | array\<string\> | no | Discovery tags. **Wrong type here is a hard load error** (see §2.7). |
| `defaultEnabled` | boolean | no | Whether the plugin starts enabled when the user has set nothing. Default `true`. v2.1.154+; earlier versions ignore it and enable on install. See §7.3. |

### 2.3 Component path fields

| Field | Type | Replaces or adds? | Semantics |
|---|---|---|---|
| `skills` | string\|array | **ADDS** to default `skills/` | Directories containing `<name>/SKILL.md`. The default `skills/` is always scanned too. *Exception:* for a marketplace entry whose `source` resolves to the marketplace root, listing specific subdirs **replaces** the default scan. |
| `commands` | string\|array | **REPLACES** default `commands/` | Flat `.md` skill files or directories. |
| `agents` | string\|array | **REPLACES** default `agents/` | Agent `.md` files. |
| `outputStyles` | string\|array | **REPLACES** default `output-styles/` | Output style definitions. |
| `hooks` | string\|array\|object | own merge rules | Path(s) to hook config, or inline config object. |
| `mcpServers` | string\|array\|object | own merge rules | Path(s) to MCP config, or inline config object. |
| `lspServers` | string\|array\|object | own merge rules | LSP configs. |
| `experimental.themes` | string\|array | **REPLACES** default `themes/` | Color themes. |
| `experimental.monitors` | string\|array | **REPLACES** default `monitors/` | Background monitors. |
| `userConfig` | object | — | Values prompted at enable time. §2.5. |
| `channels` | array | — | Channel declarations bound to an MCP server. §2.6. |
| `dependencies` | array | — | `["helper-lib", {"name":"secrets-vault","version":"~2.1.0"}]`. |

The replace-vs-add asymmetry is real and load-bearing. To keep a default *and* add more,
list it explicitly: `"commands": ["./commands/", "./extras/"]`.

**Path rules for all component fields:**
- Paths must be **relative to the plugin root and start with `./`**. Absolute paths fail.
- `../` traversal outside the plugin root does not work after install — external files
  are not copied into the cache.
- Multiple paths may be given as arrays.
- When a skill path points at a directory containing `SKILL.md` directly (e.g.
  `"skills": ["./"]`), the **frontmatter `name` determines the invocation name**;
  directory basename is the fallback. This matters because for marketplace installs the
  install directory is a *version string* that changes on every update.

Since v2.1.140, when a plugin has both a default folder *and* the matching manifest key,
Claude Code **warns about the ignored folder** in `claude plugin list` and the `/plugin`
detail view. The plugin still loads via the manifest paths. It does not warn when the
manifest key points *into* the default folder.

Since v2.1.142, a plugin with `SKILL.md` at its root, no `skills/` subdir, and no
`skills` manifest field is **automatically loaded as a single-skill plugin** — no
`"skills": ["./"]` needed.

**Real example** — `impeccable` relocates its skills entirely:
`/Users/maverick/.claude/plugins/cache/impeccable/impeccable/1.6.0/.claude-plugin/plugin.json`
```json
{
  "name": "impeccable",
  "description": "Design vocabulary and skills for frontend development. …",
  "version": "1.6.0",
  "author": { "name": "Paul Bakaus", "email": "paul@paulbakaus.com" },
  "homepage": "https://impeccable.style",
  "repository": "https://github.com/pbakaus/impeccable",
  "skills": "./.claude/skills"
}
```
Note `skills` pointing into a *dotfile* directory. Any ccstack scanner that assumes
`<plugin>/skills/` will find zero skills for `impeccable`, which actually ships 21.

### 2.4 Experimental components

`themes` and `monitors` live under the `experimental` key. Their manifest schema may
change between releases. Declaring them at the top level still works today,
`claude plugin validate` warns, and **a future release will require `experimental.*`**.

### 2.5 `userConfig`

Declares values Claude Code prompts for when the plugin is enabled.

```json
{
  "userConfig": {
    "api_endpoint": { "type": "string", "title": "API endpoint", "description": "Your team's API endpoint" },
    "api_token":    { "type": "string", "title": "API token", "description": "API authentication token", "sensitive": true }
  }
}
```

| Field | Req | Description |
|---|:--:|---|
| `type` | yes | `string` \| `number` \| `boolean` \| `directory` \| `file` |
| `title` | yes | Label in the config dialog |
| `description` | yes | Help text |
| `sensitive` | no | Masks input; stores in **secure storage, not settings.json** |
| `required` | no | Validation fails when empty |
| `default` | no | Value when user provides nothing |
| `multiple` | no | For `string`, allow an array |
| `min`/`max` | no | Bounds for `number` |

Substitutable as `${user_config.KEY}` in MCP/LSP configs and hook commands; non-sensitive
values also in skill and agent content. All values are exported to hook processes as
`CLAUDE_PLUGIN_OPTION_<KEY>` (key uppercased).

**Security carve-out (v2.1.207+):** fields that run in a shell **reject**
`${user_config.*}` — substituting a value into a shell command would let the shell execute
its contents. Rejected: shell-form hook commands, monitor commands, MCP `headersHelper`.
Each has an alternative (exec form with `args`; read `CLAUDE_PLUGIN_OPTION_<KEY>`; read a
config file). Before v2.1.207 these substituted — plugins relying on it are now broken.

**Storage (critical for ccstack):** non-sensitive values go under `pluginConfigs` in
settings as `pluginConfigs[<plugin-id>].options`. **As of v2.1.207 Claude Code writes to
user settings and reads back only from user settings, `--settings`, and managed settings.
Entries in a project's `.claude/settings.json` or `.claude/settings.local.json` are
ignored.** Before v2.1.207 project and local were also read. Sensitive values go to the
macOS Keychain (or `~/.claude/.credentials.json`), sharing an **~2 KB total limit** with
OAuth tokens.

> ccstack must render project-scope `pluginConfigs` as **inert** on 2.1.207+, not as
> effective config. Writing them there is a silent no-op — exactly the class of bug the
> "effective config" view exists to expose.

### 2.6 `channels`

```json
{
  "channels": [
    { "server": "telegram",
      "userConfig": {
        "bot_token": { "type": "string", "title": "Bot token", "description": "Telegram bot token", "sensitive": true },
        "owner_id":  { "type": "string", "title": "Owner ID", "description": "Your Telegram user ID" }
      } }
  ]
}
```
`server` is required and **must match a key in the plugin's `mcpServers`**.

### 2.7 Unrecognized fields

Claude Code **ignores unrecognized top-level fields**. One manifest can double as a VS
Code/Cursor extension manifest, npm `package.json`, or MCPB/DXT bundle manifest.

`claude plugin validate` reports unrecognized fields as **warnings, not errors**; a
near-miss name gets a "did you mean" suggestion. A plugin with only such warnings passes
and loads. **Wrong types still fail** — `keywords` as a string instead of an array is a
load error. `--strict` promotes warnings to errors (exit 1) for CI.

Verified live:
```
$ claude plugin validate ~/.claude/plugins/cache/marketingskills/marketing-skills/2.5.1
⚠ Found 1 warning:
  ❯ metadata.repository: Unknown field 'repository'. Claude Code ignores it at load time.
✔ Validation passed with warnings
```

> **ccstack rule:** never present an unknown-field warning as a blocking error. The
> Errata screen should classify validate output into *blocking* (type errors, bad JSON,
> missing `name`) vs *advisory* (unknown fields, ignored-folder warnings).

---

## 3. Component inventory — format and load semantics

### 3.1 Default locations

| Component | Default location | Notes |
|---|---|---|
| Manifest | `.claude-plugin/plugin.json` | optional |
| Skills | `skills/<name>/SKILL.md` | supporting files may sit alongside |
| Commands | `commands/*.md` | flat markdown; **legacy — use `skills/` for new plugins** |
| Agents | `agents/*.md` | subagent definitions |
| Output styles | `output-styles/*.md` | |
| Themes | `themes/*.json` | experimental |
| Hooks | `hooks/hooks.json` | |
| MCP servers | `.mcp.json` | plugin root |
| LSP servers | `.lsp.json` | plugin root |
| Monitors | `monitors/monitors.json` | experimental |
| Executables | `bin/` | **added to the Bash tool's `PATH`**; invokable as bare commands while the plugin is enabled |
| Settings | `settings.json` | **only `agent` and `subagentStatusLine` keys** — §4 |

### 3.2 Namespacing

| Component | Invocation form |
|---|---|
| Skill / command | `/plugin-name:skill-name` |
| Agent | `plugin-name:agent-name` in the @-mention typeahead |
| MCP tool | `mcp__plugin_<plugin-name>_<server-name>__<tool>` |
| MCP server (in an `mcp_tool` hook's `server` field) | `plugin:<plugin-name>:<server-name>` |
| Plugin theme (persisted in config) | `custom:<plugin-name>:<slug>` |

**A hook matcher written against the bare MCP server key never fires.** It must use the
scoped tool name. This is a silent-failure trap ccstack's hook validator should catch.

### 3.3 Agents inside plugins

Supported frontmatter: `name`, `description`, `model`, `effort`, `maxTurns`, `tools`,
`disallowedTools`, `skills`, `memory`, `background`, `isolation` (only valid value:
`"worktree"`).

**For security, `hooks`, `mcpServers`, and `permissionMode` are NOT supported for
plugin-shipped agents** — even though they are valid for personal/project agents. ccstack
must apply a different frontmatter schema depending on whether an agent file lives inside
a plugin.

### 3.4 Hooks inside plugins

Location: `hooks/hooks.json`, or inline in `plugin.json`. Same lifecycle events as
user-defined hooks. Hook types: `command`, `http`, `mcp_tool`, `prompt`, `agent`.

Full event list (v2.1.215): `SessionStart`, `Setup`, `UserPromptSubmit`,
`UserPromptExpansion`, `PreToolUse`, `PermissionRequest`, `PermissionDenied`,
`PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Notification`, `MessageDisplay`,
`SubagentStart`, `SubagentStop`, `TaskCreated`, `TaskCompleted`, `Stop`, `StopFailure`,
`TeammateIdle`, `InstructionsLoaded`, `ConfigChange`, `CwdChanged`, `FileChanged`,
`WorktreeCreate`, `WorktreeRemove`, `PreCompact`, `PostCompact`, `Elicitation`,
`ElicitationResult`, `SessionEnd`.

**Real example** —
`/Users/maverick/.claude/plugins/cache/claude-plugins-official/superpowers/6.1.1/hooks/hooks.json`
```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup|clear|compact",
        "hooks": [
          { "type": "command",
            "command": "\"${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd\" session-start",
            "async": false }
        ]
      }
    ]
  }
}
```
Note `async` — a real field not in the reference tables. Note also the quoting of
`${CLAUDE_PLUGIN_ROOT}` inside the command string.

### 3.5 MCP servers inside plugins

`.mcp.json` at plugin root, or inline `mcpServers` in `plugin.json`. Standard MCP config.
Servers start automatically when the plugin is enabled.

**Real example** —
`/Users/maverick/.claude/plugins/cache/shopify-ai-toolkit/shopify-plugin/1.0.0/.mcp.json`
```json
{ "mcpServers": {} }
```
An empty-but-present `.mcp.json` is legal and real. ccstack must not treat "file exists"
as "provides MCP servers".

### 3.6 LSP servers

`.lsp.json` at plugin root, or inline `lspServers`. Required per server: `command`,
`extensionToLanguage`. Optional: `args`, `transport` (`stdio` default | `socket`), `env`,
`initializationOptions`, `settings`, `workspaceFolder`, `startupTimeout`,
`shutdownTimeout`, `restartOnCrash` (default `true`), `maxRestarts`, `diagnostics`
(default `true`).

`restartOnCrash` and `shutdownTimeout` **require v2.1.205+**. Before that, the schema
accepted them but setting either caused Claude Code to **skip the server entirely**, with
the reason visible only in `claude --debug`.

When multiple enabled LSP servers declare the same extension, **the first registered wins
and the others never start**; `/plugin` warns naming the active plugin. A server that
fails to initialize is skipped and does not claim its extensions (v2.1.205+; before that
a failed server still blocked others).

### 3.7 Monitors

`monitors/monitors.json` — a JSON **array** of entries. Required: `name`, `command`,
`description`. Optional: `when` (`"always"` default, or `"on-skill-invoke:<skill-name>"`).

Monitors run only in interactive CLI sessions, **unsandboxed at the same trust level as
hooks**, and are skipped where the Monitor tool is unavailable. `command` supports
`${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`, `${CLAUDE_PROJECT_DIR}` and any
`${ENV_VAR}` — but **not** `${user_config.*}` (§2.5).

**Disabling a plugin mid-session does not stop already-running monitors.** They stop only
at session end. ccstack's effect-status chip for a plugin disable must say so.

### 3.8 Themes

`themes/*.json` with `base` preset and sparse `overrides`:
```json
{ "name": "Dracula", "base": "dark",
  "overrides": { "claude": "#bd93f9", "error": "#ff5555", "success": "#50fa7b" } }
```
Plugin themes are read-only; `Ctrl+E` in `/theme` copies one into `~/.claude/themes/`.

### 3.9 `CLAUDE.md` inside a plugin

**A `CLAUDE.md` at the plugin root is NOT loaded as project context.** Plugins contribute
context through skills, agents, and hooks. Several real plugins on this machine ship a
root `CLAUDE.md` (`superpowers`, `impeccable`, `marketing-skills`,
`compound-engineering`) — all inert as context. ccstack must not display these as
contributing to the memory/context surface.

---

## 4. Plugin-scoped `settings.json`

A `settings.json` at the plugin root supplies defaults applied when the plugin is enabled.

**Only two keys are currently supported:**

| Key | Purpose |
|---|---|
| `agent` | Subagent defaults (see `/en/sub-agents`) |
| `subagentStatusLine` | Subagent status line (see `/en/statusline#subagent-status-lines`) |

Everything else in a plugin `settings.json` is ignored. **No plugin in the live corpus
ships one** — ccstack should treat this as a rare, advanced surface and must not imply a
plugin can set arbitrary settings keys.

---

## 5. Path variables

| Variable | Resolves to | Use for |
|---|---|---|
| `${CLAUDE_PLUGIN_ROOT}` | absolute path to the plugin's install directory | bundled scripts, binaries, config files |
| `${CLAUDE_PLUGIN_DATA}` | persistent dir surviving updates, created on first reference | `node_modules`, venvs, generated code, caches |
| `${CLAUDE_PROJECT_DIR}` | the project root | project-local scripts and config |

All three are exported as env vars to hook processes and to MCP/LSP subprocesses. Inline
substitution depends on the component:

| Component | Fields where placeholders resolve |
|---|---|
| Skill and agent content | anywhere the placeholder appears |
| Hook and monitor commands | anywhere the placeholder appears |
| MCP `stdio` servers | `command`, `args`, `env` |
| MCP `http`/`sse`/`ws` servers | `url`, `headers`, `headersHelper` |
| LSP servers | `command`, `args`, `env`, `workspaceFolder` |

**`${CLAUDE_PLUGIN_ROOT}` changes when the plugin updates.** The previous version's
directory stays on disk ~7 days, then is cleaned up. Never write state there.

**On mid-session update**, hooks, monitors, MCP and LSP servers keep using the *previous*
version's path. `/reload-plugins` switches hooks, MCP, and LSP to the new path;
**monitors require a full session restart**.

### 5.1 Persistent data directory

`${CLAUDE_PLUGIN_DATA}` → `~/.claude/plugins/data/{id}/`, where `{id}` is the plugin
identifier with every character outside `[a-zA-Z0-9_-]` replaced by `-`. So
`formatter@my-marketplace` → `~/.claude/plugins/data/formatter-my-marketplace/`.

Live corpus at `/Users/maverick/.claude/plugins/data/`:
```
superpowers-inline
superpowers-claude-plugins-official
swift-lsp-claude-plugins-official
rust-analyzer-lsp-claude-plugins-official
```
Note `superpowers-inline` — an id form (`inline`) produced by a delivery path other than
a marketplace install. ccstack's id→data-dir mapping must be derived by applying the
sanitization rule, never by assuming `<plugin>-<marketplace>`.

The data dir is deleted when the plugin is uninstalled from its last scope. `/plugin`
shows its size and prompts; the CLI deletes by default, `--keep-data` preserves.

---

## 6. Plugin cache and file resolution

Marketplace plugins are **copied** to `~/.claude/plugins/cache` rather than used in
place, for security and verification. Each installed version is its own directory. On
update or uninstall, the previous version directory is marked orphaned and removed
**7 days later** — the grace period lets concurrent sessions that already loaded the old
version keep running. Glob and Grep skip orphaned version directories.

**Path traversal:** installed plugins cannot reference files outside their directory.
`../shared-utils` will not work post-install.

**Symlinks**, when a plugin is copied into the cache:

| Symlink target resolves | Behavior |
|---|---|
| Within the plugin's own directory | preserved as a relative symlink |
| Elsewhere within the same marketplace | **dereferenced** — target content copied in |
| Outside the marketplace | **skipped** for security |

For `--plugin-dir` / local-path installs, only symlinks resolving within the plugin's own
directory are preserved.

### 6.1 The `.in_use` directory (undocumented)

Every cached plugin version has a `.in_use/` directory containing one file per live
session PID:

```
$ cat ~/.claude/plugins/cache/claude-plugins-official/superpowers/6.1.1/.in_use/28246
{"pid":28246,"procStart":"Mon Jul 20 13:04:07 2026"}
```

`~/.claude/plugins/.last_inuse_sweep` holds the timestamp of the last reaper pass
(`2026-07-20T12:48:46.319Z` here). This is the mechanism behind the 7-day orphan grace
period. **It is not in the docs.**

> **ccstack must never delete cache directories itself.** Reaping is Claude Code's job and
> is coordinated through these liveness markers. ccstack may *read* `.in_use/` to show
> "in use by N live sessions", which is genuinely useful for the "safe to change?"
> question, but must not write there.

---

## 7. Install state and enablement — the model ccstack must implement

### 7.1 `installed_plugins.json` v2 — exact schema

`/Users/maverick/.claude/plugins/installed_plugins.json`

```json
{
  "version": 2,
  "plugins": {
    "<plugin>@<marketplace>": [ { …install record… }, … ]
  }
}
```

`version` is the **file format version**, currently `2`. `plugins` maps the qualified
plugin id to an **array** of install records — because the same plugin can be installed
at multiple scopes simultaneously.

Install record fields:

| Field | Type | Always? | Semantics |
|---|---|:--:|---|
| `scope` | `"user"`\|`"project"`\|`"local"`\|`"managed"` | yes | Which settings scope this install belongs to |
| `installPath` | string (abs) | yes | `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/` |
| `version` | string | yes | Resolved version, **or the literal `"unknown"`** — §7.2 |
| `installedAt` | ISO 8601 | yes | First install time |
| `lastUpdated` | ISO 8601 | yes | Last update time |
| `gitCommitSha` | string (40 hex) | **no** | Source commit; **absent for some records** |
| `projectPath` | string (abs) | only when `scope` is `project`/`local` | Which project the install belongs to |

Real records from this machine:

```json
"superpowers@claude-plugins-official": [
  { "scope": "user",
    "installPath": "/Users/maverick/.claude/plugins/cache/claude-plugins-official/superpowers/6.1.1",
    "version": "6.1.1",
    "installedAt": "2026-03-07T14:28:23.397Z",
    "lastUpdated":  "2026-07-03T09:35:26.654Z",
    "gitCommitSha": "e4a2375cb705ca5800f0833528ce36a3faf9017a" }
],
"marketing-skills@marketingskills": [
  { "scope": "project",
    "projectPath": "/Users/maverick/code/projects/scaleup-studio/website",
    "installPath": "/Users/maverick/.claude/plugins/cache/marketingskills/marketing-skills/2.5.1",
    "version": "2.5.1",
    "installedAt": "2026-03-21T21:34:53.159Z",
    "lastUpdated":  "2026-06-22T13:02:35.620Z",
    "gitCommitSha": "8bfcdffb655f16e713940cd04fb08891899c47db" }
],
"swift-lsp@claude-plugins-official": [
  { "scope": "user",
    "installPath": "/Users/maverick/.claude/plugins/cache/claude-plugins-official/swift-lsp/1.0.0",
    "version": "1.0.0",
    "installedAt": "2026-04-25T23:20:11.936Z",
    "lastUpdated":  "2026-04-25T23:20:11.936Z" }
]
```
The `swift-lsp` record has **no `gitCommitSha`** — the field is genuinely optional.

**`installPath` convention:** `<cache>/<marketplace>/<plugin>/<version>/`. The last
segment is the *resolved version string*, so it is literally `unknown` for unversioned
plugins:
`/Users/maverick/.claude/plugins/cache/claude-plugins-official/frontend-design/unknown`.

### 7.2 The `"unknown"` version case — when, and what it means for updates

Version resolution takes the **first** of:

1. `version` in the plugin's `plugin.json`
2. `version` in the plugin's marketplace entry
3. the **git commit SHA** of the plugin's source — for `github`, `url`, `git-subdir`, and
   relative-path sources inside a git-hosted marketplace
4. `"unknown"` — for `npm` sources, or local directories not inside a git repository

Four plugins on this machine resolve to `unknown`: `frontend-design`, `commit-commands`,
`pr-review-toolkit` (all `@claude-plugins-official`). Their records look like:

```json
"frontend-design@claude-plugins-official": [
  { "scope": "user",
    "installPath": ".../claude-plugins-official/frontend-design/unknown",
    "version": "unknown",
    "installedAt": "2026-03-07T14:28:07.445Z",
    "lastUpdated": "2026-07-20T13:17:43.529Z",
    "gitCommitSha": "aae862b7b79e7abaa1594842f343a84f7b5dafb0" }
]
```

**Doc-vs-reality discrepancy (loud):** by the documented ladder, a relative-path source in
a git-hosted marketplace should resolve at step 3 to the commit SHA and never reach
`unknown`. These three are relative-path entries in the git-hosted
`anthropics/claude-plugins-official` marketplace, they carry **no `version`** in either
manifest or marketplace entry, they **do have a `gitCommitSha` recorded** — and yet
`version` is `"unknown"`. So on 2.1.215 the SHA is stored as provenance metadata but is
**not** promoted into the version slot for these entries.

Three of them share the identical SHA `aae862b7…` and identical `lastUpdated`
`2026-07-20T13:17:43.529Z`, which is the marketplace's own `lastUpdated` in
`known_marketplaces.json` — i.e. the SHA recorded is the **marketplace repo's** commit,
not a per-plugin commit. That explains the behavior: for relative-path sources there is no
distinct plugin commit to version by, so the resolver falls through to `unknown` while
still recording the marketplace SHA.

**Consequences for update detection, which ccstack must surface honestly:**

- Version is the **cache key** for updates. `/plugin update` computes the current version
  and **skips if it matches**. Two different upstream states that both resolve to
  `unknown` compare equal.
- Therefore **ccstack cannot compute "update available" for `version: "unknown"` plugins
  by comparing version strings.** The only real signal is `gitCommitSha` vs the
  marketplace's current SHA — and for relative-path entries that is the marketplace SHA,
  so it moves whenever *anything* in the marketplace moves, not just this plugin.
- ccstack should render these as **"version: unversioned (tracks marketplace)"** with the
  short SHA and `lastUpdated`, and must **not** show a false "up to date" badge. Showing
  a green "latest" checkmark here would be a lie.
- Conversely, a plugin with an explicit `version` is **pinned**: pushing new commits
  without bumping the field does nothing, and `/plugin update` reports "already at the
  latest version". ccstack should surface *that* as a distinct state too ("pinned to
  1.0.0") rather than conflating pinned-and-stale with up-to-date.

### 7.3 `enabledPlugins` semantics — CRITICAL for ccstack

**Key format:** `"<plugin-name>@<marketplace-name>": <boolean>`.

The `<plugin-name>` is the **marketplace entry name**, which wins over `plugin.json`'s
`name` when they differ. Skills-directory plugins use the literal marketplace segment
`skills-dir`, e.g. `"my-tool@skills-dir": true`.

**Value semantics:**

| State | Meaning |
|---|---|
| `true` | explicitly enabled at this scope |
| `false` | explicitly **disabled** at this scope |
| **absent** | no opinion at this scope — defer to lower-precedence scopes, then to `defaultEnabled`, then to `true` |

The three-state (true / false / absent) distinction is the whole game. **`false` is not
the same as absent** — `false` is an active override, absent is a deferral. Any ccstack UI
that renders a plugin toggle as a two-state checkbox per scope is wrong; it must be
tri-state (on / off / inherit), exactly like the per-scope toggles in the design.

**Precedence and merge.** `enabledPlugins` is an **object/map**, and settings objects
merge key-by-key across scopes with higher-precedence scopes winning **per key** (unlike
arrays, which concat+dedupe). The precedence chain, highest first:

1. Managed settings (enterprise; **read-only to Claude Code and to ccstack**)
2. CLI args (session only)
3. `.claude/settings.local.json` (project-local, gitignored)
4. `.claude/settings.json` (project, shared)
5. `~/.claude/settings.json` (user-global)

**Can a project disable a user-enabled plugin? Yes.** A project's
`.claude/settings.json` with `"foo@bar": false` overrides a user-scope `"foo@bar": true`,
because project sits above user in the chain and the key resolves at the highest scope
that has an opinion. Local overrides project; managed overrides everything and cannot be
overridden by user or project config.

The corollary matters as much: **a project cannot be prevented from enabling a plugin the
user disabled**, and a project *can* enable a plugin the user never installed — which
produces the orphan case in §7.5.

**What decides state when no scope has an opinion:**
1. an entry in `enabledPlugins` at any scope (persists across updates and reinstalls —
   once written, changing `defaultEnabled` in a later release will **not** flip the user)
2. a dependency requirement — when a plugin is required by another active plugin, Claude
   Code **writes `true`** for it at install/enable time, giving it an explicit setting
3. `defaultEnabled` in the marketplace entry (takes precedence over plugin.json)
4. `defaultEnabled` in `plugin.json`
5. `true`

**Live corpus.** `/Users/maverick/.claude/settings.json`:
```json
"enabledPlugins": {
  "claude-code-setup@claude-plugins-official": true,
  "commit-commands@claude-plugins-official": true,
  "compound-engineering@compound-engineering-plugin": true,
  "frontend-design@claude-plugins-official": true,
  "impeccable@impeccable": true,
  "marketing-skills@marketingskills": true,
  "pr-review-toolkit@claude-plugins-official": true,
  "rust-analyzer-lsp@claude-plugins-official": true,
  "superpowers@claude-plugins-official": true,
  "swift-lsp@claude-plugins-official": true
}
```
`/Users/maverick/code/projects/scaleup-studio/.claude/settings.json`:
```json
"enabledPlugins": { "shopify-plugin@shopify-ai-toolkit": true }
```
`/Users/maverick/code/projects/scaleup-studio/website/.claude/settings.json`:
```json
"enabledPlugins": {
  "frontend-design@claude-code-plugins": true,
  "marketing-skills@marketingskills": true
}
```

### 7.4 Four real join anomalies in this corpus

These are not hypotheticals — every one is live on this machine, and each breaks a naive
implementation.

1. **Enabled-at-user, installed-at-project.** `marketing-skills@marketingskills` has
   `scope: "project"` with `projectPath: …/scaleup-studio/website`, yet is `true` in
   **user** `enabledPlugins`. Install scope and enablement scope are **independent axes**.
   ccstack must model them as two separate columns, never one "scope" field.

2. **Orphan enablement — marketplace does not exist.**
   `"frontend-design@claude-code-plugins": true` in the website project references
   marketplace `claude-code-plugins`, which is **not** in `known_marketplaces.json` (the
   real one is `claude-plugins-official`). This is a stale key from a renamed marketplace.
   ccstack must detect `enabledPlugins` keys whose marketplace is unknown and surface them
   as **orphans with a "remove stale key" action** — this is exactly the drift the app
   exists to catch.

3. **Enabled but not installed.** `superpowers@claude-plugins-official` is `true` in user
   settings and has an install record; but the reverse also occurs — an `enabledPlugins`
   key can exist with **no** install record at all (any project that enables a plugin the
   user never installed). Enablement is a *settings assertion*, not evidence of presence.

4. **Installed but disabled.** `shopify-plugin@shopify-ai-toolkit` has an install record
   and `claude plugin list --json` reports `"enabled": false` — it is enabled only in the
   `scaleup-studio` project scope, and this session's cwd is elsewhere. **Enablement is
   cwd-dependent.** ccstack's scope selector must drive this computation; a global
   "enabled" boolean is meaningless.

### 7.5 `claude plugin list --json` — the resolved view

```json
[
  { "id": "claude-code-setup@claude-plugins-official",
    "version": "1.0.0",
    "scope": "user",
    "enabled": true,
    "installPath": "/Users/maverick/.claude/plugins/cache/claude-plugins-official/claude-code-setup/1.0.0",
    "installedAt": "2026-03-07T14:28:54.122Z",
    "lastUpdated": "2026-03-07T14:28:54.122Z" },
  { "id": "marketing-skills@marketingskills",
    "version": "2.5.1", "scope": "project", "enabled": true,
    "installPath": ".../marketingskills/marketing-skills/2.5.1",
    "installedAt": "2026-03-21T21:34:53.159Z",
    "lastUpdated": "2026-06-22T13:02:35.620Z",
    "projectPath": "/Users/maverick/code/projects/scaleup-studio/website" }
]
```

This is `installed_plugins.json` **plus a resolved `enabled` boolean** computed against
the current cwd. It has the same coverage limits as the install file: it includes
`@skills-dir` plugins but **excludes** `--plugin-dir`/`--plugin-url` sideloads (unless the
same flag precedes the subcommand) and **cannot show plugins that are enabled but never
installed**.

> **ccstack should use `claude plugin list --json` as a cross-check, not as the source of
> truth.** It collapses the tri-state into one boolean and drops orphan `enabledPlugins`
> keys — precisely the anomalies §7.4 says the app must expose. Read the raw files for
> truth; run the CLI to verify agreement, and flag disagreement as drift.

### 7.6 How ccstack reads and writes enable state safely

**Reading.** Build the effective state per plugin id as a function of the selected scope:
```
resolve(id, cwd) =
  first scope in [managed, local, project, user] with an explicit entry for id
  → that boolean, tagged with the winning scope (provenance)
  → else defaultEnabled(marketplace entry) ?? defaultEnabled(plugin.json) ?? true
```
Always keep the **winning scope** alongside the value. The right panel should show all
four scopes with their tri-state, and mark which one wins — the provenance view is the
product.

**Writing.**
- Write only the **one key** being toggled, into the **one settings file** for the chosen
  scope. Never rewrite the whole `enabledPlugins` object.
- Preserve formatting and key order of the rest of the file; these are hand-edited files
  and a reformat is a destructive diff.
- Writing `true` at project scope does **not** remove a user-scope `false` — it shadows
  it. The UI must say "overrides user (off)" rather than implying the user setting changed.
- "Inherit" means **deleting the key**, not writing `false`. Getting this wrong turns a
  deferral into a hard override and is the most likely bug in this surface.
- Managed settings are read-only. Render as locked with a tooltip; never attempt a write.
- Prefer writing settings files directly over shelling out to `claude plugin enable`:
  the CLI auto-detects scope, transitively enables dependencies, and **refuses to disable
  a plugin another enabled plugin depends on**. Those are correct behaviors but they are
  *implicit* — ccstack's contract is a dry-run diff that shows every file that will change
  before it changes. If ccstack does shell out, it must re-read and diff afterward.

**Dependency interlocks.** `claude plugin enable` enables dependencies transitively at the
same scope and **fails when a dependency is not installed**. `claude plugin disable`
**fails when another enabled plugin depends on the target**, and the error includes a
chained command to disable dependents first. ccstack must compute the dependency closure
and present it in the dry-run, not discover it from a failed command.

### 7.7 When changes take effect

| Change | Effect |
|---|---|
| `enabledPlugins` toggle | `/reload-plugins`, or a new session |
| Skill `SKILL.md` body edit (skills-dir plugin) | **immediate**, current session |
| Plugin `hooks/`, `.mcp.json`, `agents/`, `output-styles/` | `/reload-plugins` or restart |
| Plugin update mid-session (hooks, MCP, LSP paths) | `/reload-plugins` switches to new path |
| Plugin update mid-session (**monitors**) | **full session restart** |
| Disabling a plugin with running monitors | monitors keep running until session end |
| `pluginConfigs` at project/local scope (v2.1.207+) | **never** — silently ignored |

Every mutating control in ccstack needs an effect-status chip drawn from this table.
"Needs `/reload-plugins`" and "needs a new session" are different chips and must not be
merged.

---

## 8. Versioning

Resolution ladder: `plugin.json` `version` → marketplace entry `version` → git commit SHA
→ `"unknown"`. See §7.2 for the observed deviation.

| Approach | How | Update behavior | Best for |
|---|---|---|---|
| **Explicit version** | `"version": "2.1.0"` in `plugin.json` | users update only when the field changes; new commits alone do nothing | published plugins with release cycles |
| **Commit-SHA version** | omit `version` from both manifest and marketplace entry | every new commit is a new version | internal/actively-developed plugins |

**Never set `version` in both places** — Claude Code always uses the `plugin.json` value
**without warning**, so a stale manifest version silently masks the marketplace one. This
is a good candidate for a ccstack lint.

`claude plugin tag [path]` creates a `{name}--v{version}` git tag, validating that
`plugin.json` and any enclosing marketplace entry agree. Flags: `--dry-run`, `--push`,
`--remote <name>` (default `origin`), `-m/--message <msg>` (`%s` = version), `-f/--force`.

---

## 9. CLI surface (`claude plugin`), 2.1.215

Full inventory from `--help`. See `marketplaces.md` §5 for `claude plugin marketplace`.

| Subcommand | Mutating? | Notes |
|---|:--:|---|
| `list [--json] [--available]` | **read-only** | `--available` requires `--json` |
| `details <name>` | **read-only** | component inventory + projected token cost |
| `validate <path> [--strict]` | **read-only** | validates a plugin *or* marketplace manifest |
| `install\|i <plugin>` | mutating | `-s/--scope user\|project\|local` (default `user`), `--config <key=value>` (repeatable) |
| `uninstall\|remove <plugin>` | mutating | `-s/--scope`, `--keep-data`, `--prune`, `-y/--yes` |
| `update <plugin>` | mutating | `-s/--scope user\|project\|local\|managed`; **restart required to apply** |
| `enable <plugin>` | mutating | `-s/--scope` (default: auto-detect) |
| `disable [plugin]` | mutating | `-a/--all` (can't combine with `--scope`), `-s/--scope` |
| `init\|new <name>` | mutating | scaffolds at `~/.claude/skills/<name>/`; `--with skills agents hooks mcp lsp output-style channel`, `--author`, `--author-email`, `--description`, `-f/--force` |
| `prune\|autoremove` | mutating | `--dry-run`, `-s/--scope`, `-y/--yes` |
| `tag [path]` | mutating (git) | `--dry-run`, `--push`, `--remote`, `-m`, `-f` |
| `eval [target]` | **runs agents; costs money** | see below |
| `marketplace …` | mixed | see `marketplaces.md` |

**Safe for ccstack to invoke freely:** `list`, `details`, `validate`,
`marketplace list`, and any `--dry-run` form. Everything else must go through the
dry-run-diff/Errata gate.

`claude plugin eval` runs real agent turns against eval cases and can incur cost; it takes
`--max-cost-usd`, `--threshold`, `--judge-model`, `--ablation`, `--json [path]`,
`--report <path>`, `--publish-report`. **ccstack must never invoke `eval` implicitly.**
Note `--publish-report` uploads an HTML report to claude.ai — an outward-facing action
that requires explicit user consent.

`claude plugin details <name>` output shape (documented example):
```
dependency-guard 1.2.0
  Dependency analysis for Claude Code sessions
  Source: dependency-guard@example-marketplace

Component inventory
  Skills (2)  scan-dependencies, review-changes
  Agents (0)
  Hooks (1)  SessionStart  (harness-only — no model context cost)
  MCP servers (0)
  LSP servers (0)

Projected token cost
  Always-on:   ~180 tok   added to every session
```
It is **plain text, not JSON**. Always-on cost is computed via the `count_tokens` API for
the active model, with a character-based fallback when unreachable. If ccstack wants a
token-cost column it must either parse this text or reimplement the estimate — parsing an
unstable human format is the worse choice; prefer computing it in-app from the same
inputs.

---

## 10. Sideloading and seeding

- `claude --plugin-dir <dir>` / `--plugin-url <url>` load a plugin for **one session
  only**. No install record. Invisible to a bare `claude plugin list`.
- `CLAUDE_CODE_PLUGIN_SEED_DIR` pre-populates marketplaces and caches for containers/CI,
  mirroring `~/.claude/plugins` structure. **Read-only**; seed entries take precedence and
  overwrite matching user config each startup; `marketplace remove`/`update` against a
  seed-managed marketplace **fails**.
- `disableSideloadFlags` (managed settings) rejects the sideload CLI flags entirely.

ccstack cannot observe sideloaded plugins from disk. If the app ever claims "this is
everything loaded in your session", that claim is false in the presence of `--plugin-dir`.
Prefer "everything configured" phrasing.

---

## 11. Doc-vs-reality discrepancies — read this section

1. **`version: "unknown"` despite a recorded `gitCommitSha` and a git-hosted
   relative-path source.** The documented ladder says step 3 (commit SHA) should apply.
   Three live plugins (`frontend-design`, `commit-commands`, `pr-review-toolkit`
   `@claude-plugins-official`) sit at `unknown` with SHA `aae862b7…` recorded. The SHA is
   the **marketplace repo's** commit, shared across all three, equal to the marketplace's
   `lastUpdated`. **Reality: relative-path entries in a git marketplace get `unknown`, not
   a per-plugin SHA.** Update detection for these is unreliable — §7.2.

2. **Installed plugins with no `.claude-plugin/plugin.json` at all.**
   `~/.claude/plugins/cache/claude-plugins-official/rust-analyzer-lsp/1.0.0/` and
   `…/swift-lsp/1.0.0/` contain only `LICENSE`, `README.md`, `.in_use`. Explanation: their
   marketplace entries set **`strict: false`** and declare `lspServers` inline, so the
   marketplace entry is the entire definition. **ccstack's plugin scanner must not require
   a manifest** — 2 of 11 installed plugins on this machine have none, and the real
   definition lives in the marketplace manifest, a different file entirely.

3. **`hooks` and `mcpServers` observed as arrays in real manifests.** The reference types
   them `string|array|object` and `string|array|object` respectively; the frequency count
   found `hooks` as both `list` and `str`, and `mcpServers` as both `dict` and `list`.
   Parsers must accept all three shapes for both.

4. **Undocumented `commit` field on `github` plugin sources.** Two official-marketplace
   entries (`fullstory`, `jfrog`) carry both `commit` **and** `sha` with *different*
   values. The source-field table documents only `repo`/`ref`/`sha`. Unknown which wins;
   ccstack should display both and not assume.

5. **Undocumented `path` field on `url` plugin sources.** 5 official entries use
   `{"source":"url","url":…,"path":…,"sha":…}`. The docs give `path` only to `git-subdir`.
   Treat `url`+`path` as a valid subdir form.

6. **`claude plugin validate <path>` resolves the *marketplace* manifest.** Pointing it at
   a plugin directory produced `Validating marketplace manifest: …/.claude-plugin/marketplace.json`
   for both a plugin cache dir and a marketplace dir. The command's target resolution is
   path-shape dependent and the message can be misleading. ccstack should show validate's
   full output verbatim, including which file it actually validated, rather than
   summarizing to "valid/invalid".

7. **`.in_use/` liveness markers and `.last_inuse_sweep` are entirely undocumented** (§6.1).

8. **`async` is a real hook field** in shipped plugin `hooks.json` (superpowers) but does
   not appear in the plugins-reference hook tables.

9. **`~/.claude/plugins/data/superpowers-inline`** exists — an `inline` id segment
   produced by a non-marketplace delivery path. Derive data-dir names by applying the
   sanitization rule to the plugin id; never assume `<plugin>-<marketplace>`.

10. **cc-surface-facts.md §5 corrections.** Its structure sketch listed
    `commands/` as merely "legacy" and omitted `themes/`, `output-styles/`, `userConfig`,
    `channels`, `dependencies`, `defaultEnabled`, `displayName`, and the entire
    `@skills-dir` delivery path. It also implied the manifest is required. All corrected
    above.

---

## 12. Implications for how ccstack must be built

- **Model install scope and enablement scope as two independent axes.** One "scope" field
  is wrong; the live corpus already violates it (§7.4.1).
- **Tri-state per-scope toggles, not checkboxes.** `true` / `false` / absent are three
  distinct states, and "inherit" must delete the key rather than write `false` (§7.6).
- **A project CAN disable a user-enabled plugin.** Precedence is per-key for objects.
  The provenance view must name the winning scope (§7.3).
- **Enablement is cwd-dependent.** The scope selector must drive the whole computation;
  there is no global "enabled" boolean (§7.4.4).
- **Do not require a manifest.** 2 of 11 installed plugins have none; their definitions
  live in the marketplace entry under `strict: false` (§11.2).
- **Do not assume `<plugin>/skills/`.** `impeccable` points `skills` at `./.claude/skills`
  and would scan as empty (§2.3).
- **Never show a green "up to date" badge for `version: "unknown"`.** Update detection is
  genuinely unreliable there; show "unversioned (tracks marketplace)" + short SHA (§7.2).
- **Detect orphan `enabledPlugins` keys** whose marketplace or plugin does not exist, and
  offer a remove action. One is live in this corpus (§7.4.2).
- **Read raw files for truth; use `claude plugin list --json` only as a cross-check.**
  The CLI collapses the tri-state and drops orphans (§7.5).
- **Never write to `~/.claude/plugins/cache` or `.in_use/`.** Reaping is Claude Code's,
  coordinated through liveness markers (§6.1).
- **Render project-scope `pluginConfigs` as inert on 2.1.207+** (§2.5).
- **Effect-status chips must distinguish** "immediate", "`/reload-plugins`", "new
  session", and "monitors need a restart" (§7.7).
- **Classify validate output** into blocking vs advisory; unknown fields are by design
  (§2.7).
- **Compute the dependency closure before any enable/disable dry-run** (§7.6).

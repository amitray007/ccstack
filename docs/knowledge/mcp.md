# MCP servers

> External tool servers Claude connects to (stdio or remote) · **Managed config** (project
> `.mcp.json` directly; User and Local through Claude CLI) · **new session**

## What it is

An MCP server is a process or endpoint that exposes tools, resources, and prompts to Claude over
the Model Context Protocol. Claude spawns a `stdio` server as a subprocess, or connects to an
`http` / `sse` / `ws` endpoint, and its tools become callable as `mcp__<server>__<tool>`.

MCP is the surface with the **most definition sites and the least merging**: five different files
can define a server, plus claude.ai connectors that are not files at all — and when the same
server is defined twice, the highest-precedence source wins **whole**. Fields are never merged
across scopes. This machine has 2 user-scope servers (`node_repl`, `tui-mcp`), 4 project
`.mcp.json` files, and 9 claude.ai connectors live.

## Where it lives

Five file locations, one shared `{"mcpServers": {…}}` envelope, plus non-file connectors. Ordered
**highest precedence first** — this is also the resolution order:

| # | Scope | Location | Shared | Management path |
|---|---|---|---|---|
| 1 | **Local** (per-project, private) | `~/.claude.json` → `projects["<abs cwd>"].mcpServers` | no | Claude CLI `mcp add/remove --scope local`; never write the file directly |
| 2 | **Project** (team) | `<project>/.mcp.json` | yes (VCS) | Direct, reviewed `.mcp.json` create/edit/remove |
| 3 | **User** (all projects) | `~/.claude.json` → top-level `mcpServers` | no | Claude CLI `mcp add/remove --scope user`; never write the file directly |
| 4 | **Plugin** | `<plugin-root>/.mcp.json` or `mcpServers` inline in `plugin.json` | with plugin | No — plugin cache, never edit in place |
| 5 | **Managed** (enterprise) | macOS `/Library/Application Support/ClaudeCode/managed-mcp.json` · Linux `/etc/claude-code/managed-mcp.json` | org-wide | No — read-only policy. **Absent on this machine** |

Plus **claude.ai connectors** — not files; they arrive from the account and are tracked in
`~/.claude.json` under `claudeAiMcpEverConnected` (9 names here). ccstack can only *deny* these via
settings, never configure them from disk.

Two paths that look like sources but are **not**, and ccstack must not treat as config:

- `~/.claude/mcp.json` — **legacy, inert.** Exists here (one `tolaria` server) but appears in no
  `claude mcp list` output and no docs. Surface it in a "stale config" report; never read as a
  source, never write.
- `~/.claude/mcp-needs-auth-cache.json` — runtime cache of servers that reported needing OAuth.
  Read-only signal ("this server needs `claude mcp login`"). Never write.

## Configuration

`type` is optional and **defaults to `stdio`**. Verified live: `sample-service/.mcp.json`'s one server omits
`type` and works.

### stdio transport

| Field | Type | Required | Default | Semantics |
|---|---|---|---|---|
| `type` | `"stdio"` | no | `stdio` | omit ⇒ stdio |
| `command` | string | **yes** | — | executable path or name on `PATH` |
| `args` | string[] | no | — | argv after `command` |
| `env` | `{string: string}` | no | — | added to the child process env |
| `timeout` | int (ms) | no | `MCP_TOOL_TIMEOUT` (≈28h) | per-tool-call wall clock. Values `<1000` are ignored. v2.1.162+ |
| `alwaysLoad` | bool | no | false | load all tools into context at startup; blocks startup up to the 5s connect timeout. v2.1.121+ |

### http / sse / ws transport

| Field | Type | Required | Default | Semantics |
|---|---|---|---|---|
| `type` | `"http"` \| `"sse"` \| `"ws"` | **yes** | — | no default; omitting means stdio. `ws` uses `wss://` |
| `url` | string | **yes** | — | an **empty** `url` renders as `not configured` and does not connect (deliberate plugin placeholder; v2.1.208+) |
| `headers` | `{string: string}` | no | — | static auth headers |
| `headersHelper` | string (shell cmd) | no | — | run at connect time, stdout JSON merged into headers. 10s timeout, runs in a shell from session cwd. **Only after workspace trust is accepted** at project/local scope |
| `oauth` | object | no | — | `{clientId?, clientSecret?, callbackPort?, scopes?}`. `scopes` is one space-separated string |
| `timeout`, `alwaysLoad` | as stdio | no | | |

`ws` accepts the same fields as `http` but supports neither OAuth nor `claude mcp add --transport`
— it must be created via `add-json` or hand-edited.

### Environment variable interpolation

Syntax `${VAR}` and `${VAR:-default}`, expanded in **`command`, `args`, `env`, `url`, `headers`**
(and `headersHelper` for plugins, v2.1.195+). Unset with no default is **not an error**: the config
loads, `claude mcp list` prints a missing-variable warning, and the literal `${VAR}` is passed
through unexpanded. Plugin-only placeholders: `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`,
`${CLAUDE_PROJECT_DIR}` — note a project/user `.mcp.json` must write `${CLAUDE_PROJECT_DIR:-.}`,
because that variable is set in the *server's* env, not Claude Code's.

### Plugin server naming

A plugin server registers as `plugin:<plugin>:<server>`; its tools are
`mcp__plugin_<plugin>_<server>__<tool>` with every non-`[A-Za-z0-9_-]` char replaced by `_`. A
permission rule or hook matcher written against bare `mcp__<server>__.*` **never fires** for a
plugin server. ccstack's permission editor must generate the fully scoped form.

## How the data is structured and exposed

### On-disk shape (real examples, this machine)

**User scope** — `~/.claude.json` top-level `mcpServers` (2 servers). `tui-mcp`, minimal stdio:

```json
"tui-mcp": { "type": "stdio", "command": "npx", "args": ["tui-mcp"], "env": {} }
```

`node_repl` is the richer case — a stdio server with a 12-key `env` block wiring the Codex.app
runtime (`NODE_REPL_*`, `CODEX_HOME`, a `NODE_REPL_TRUSTED_BROWSER_CLIENT_SHA256S` hash). It shows
why `env` must round-trip byte-faithfully: it carries operational config ccstack neither
understands nor may drop.

**Project scope** — a real `.mcp.json` (`sample-workspace/.mcp.json`), showing all the traps in one file
(**token redacted**):

```json
{
  "mcpServers": {
    "loco":   { "type": "stdio", "command": "loco",
                "args": ["mcp", "serve", "--channel-topics", "pr-review.dispatch"], "env": {} },
    "github": { "type": "http", "url": "https://api.githubcopilot.com/mcp/",
                "headers": { "Authorization": "Bearer ghp_…REDACTED — a real token is committed here…" } },
    "sentry": { "type": "http", "url": "https://mcp.sentry.dev/mcp" },
    "shopify-dev-mcp": { "type": "stdio", "command": "npx",
                         "args": ["-y", "@shopify/dev-mcp@1.14.2"], "env": {} }
  }
}
```

`sample-monorepo/.mcp.json` does it correctly — `${GOOGLE_DEVELOPER_KNOWLEDGE_API_KEY}`,
`${COMPOSIO_API_KEY}`, `${POSTHOG_API_KEY}` as `${VAR}` references. **`sample-workspace` and `sample-monorepo`
disagree on the same posthog/github pattern**: one hardcodes the bearer token, the other
interpolates. That contrast is the single highest-value lint this surface can ship (below).

### How ccstack's type model represents it

The scanner classifies each `.mcp.json` as a `SurfaceKind` of **`"mcp-project"`**, pinned to tier
**`EditableConfig`** in `app/server/src/core/surface.ts` (`SURFACE_TIER["mcp-project"] =
"EditableConfig"`). That is deliberately the *only* MCP kind in the type model — the write path
exists exclusively for project `.mcp.json`:

- **User / local MCP servers** live inside `~/.claude.json`, whose kind is `"claude-json"` →
  `ReadOnlyPolicy`. The type system therefore makes it *impossible to compile* a write to those
  servers through `writeSurfaceFile` (R2: `WritableTier = Extract<SurfaceTier, "EditableConfig">`).
- **Managed** servers map to `"managed-settings"` → `ReadOnlyPolicy`.
- **Plugin** servers arrive with the plugin (cache), never edited in place.

The read model in `app/server/src/core/mcp.ts` resolves each server to a 4-state status and
per-server provenance, mirroring how `skills.ts` resolves overrides:

```ts
type McpServerStatus = "approved" | "rejected" | "pending" | "not-gated";
interface McpServerView {
  surface: Surface;              // kind "mcp-project" | "claude-json" | "managed-settings"
  name: string;
  def: ServerDef;                // the winning definition, verbatim — never round-tripped lossily
  winningScope: ScopeName;       // which of the 5 sources won (replace-by-key, not merged)
  shadowedBy?: ScopeName;        // set on a struck-through duplicate
  status: McpServerStatus;       // the trust-gate state (project .mcp.json only)
  hardcodedSecretFields?: string[]; // headers/env entries holding a literal credential
}
```

### The merge / resolution rules (replace-by-key, two matching rules)

*"The entire server entry from the highest-precedence source is used; fields are not merged across
scopes."* The effective view is a **replace-by-key fold**, provenance per-server, never per-field:

- **Scopes 1–3 match duplicates by name** — same key ⇒ highest scope wins whole.
- **Plugins and connectors match by endpoint** (URL/command) — a plugin server pointing at a URL a
  higher scope already claimed is dropped as a duplicate even under a different name.
- **Managed takes exclusive control.** If `managed-mcp.json` exists, only its servers load; scopes
  1–4 are suppressed and `claude mcp add` fails.

Render a shadowed server struck-through with its winning source named.

### The trust gate — how `.mcp.json` approval is recorded

A project `.mcp.json` server is not trusted until approved. State lives in `~/.claude.json` →
`projects["<abs>"]` (present on all 58 project entries here) **and** can equivalently live in a
settings file:

| Key | Meaning |
|---|---|
| `enabledMcpjsonServers` | string[] — `.mcp.json` server names explicitly **approved** |
| `disabledMcpjsonServers` | string[] — explicitly **rejected** |
| `hasTrustDialogAccepted` | bool — workspace trust granted |

Settings-side, the same pair exists plus `enableAllProjectMcpServers` (bool). **Approval can live in
either place, so ccstack must check both.** Do not confuse these with the rarer,
**undocumented** `enabledMcpServers` / `disabledMcpServers` (no `json` infix) — those toggle
*already-configured* user-scope servers per project (`sample-app` disables user-scope `node_repl`).

**Empty arrays mean pending, not approved.** Every project entry here has
`enabledMcpjsonServers: []` and `disabledMcpjsonServers: []`, yet `claude mcp list` from `sample-workspace` shows
`loco … ⏸ Pending approval` while `github`/`sentry`/`shopify-dev-mcp` show Connected — because those
three also resolve from a higher scope or as connectors and need no `.mcp.json` approval. So
**status is a 4-state enum**: `approved` (in enabled list) · `rejected` (in disabled list) ·
`pending` (in neither, and `.mcp.json` is the winning source) · `not-gated` (won from
local/user/plugin/managed).

### HTTP surface

`app/server/src/index.ts` exposes the resolved inventory at `/api/mcp`. Mutations use explicit
preview/apply pairs:

- `/api/mcp/project/operations/preview|apply` for project `.mcp.json` create, edit, and remove,
  plus project trust states (approve, reject, or return to pending).
- `/api/mcp/cli/operations/preview|apply` for User and Local add/remove through `claude mcp`.
  Simple User and Local definitions can also be updated through a reviewed replacement operation:
  Claude removes the old definition, adds the new one, and ccstack attempts to restore the exact
  representable baseline if the add fails.
- `/api/mcp/enablement/preview|apply` for binary enable/disable controls. Shared project
  definitions use their access arrays; every other writable source uses a scoped
  `deniedMcpServers` name rule.

Apply requests are fingerprint-bound to the state that was reviewed. Project writes use the
existing atomic write path; Claude-owned scopes are re-read after the CLI exits and only report
success when the scoped registry actually changed.

## How ccstack handles it

- **Tier:** Project definitions are editable config. User/local (`claude-json`) remain read-only
  through the filesystem type model, but supported definition changes route through the Claude
  CLI instead; managed servers remain read-only.
- **Effect timing:** **new session.** ccstack cannot change a running Claude session's MCP
  context — every `.mcp.json` edit,
  `~/.claude.json` `mcpServers` edit, approval-flag change, and `claude mcp add/remove` affects the
  *next* session. Claude's interactive `/mcp` screen can change the current session, but the
  external `claude mcp` command has no enable/disable subcommand ccstack can safely invoke.
- **Toggle:** shared project servers map **Enabled** to approval and **Disabled** to rejection in
  the project's gitignored `.claude/settings.local.json`. User, Local, plugin, and Claude.ai
  connector rows add/remove an exact `{ "serverName": "…" }` rule in `deniedMcpServers`:
  `~/.claude/settings.json` in Global scope or `.claude/settings.local.json` in Project scope.
  The definition remains installed and can be restored with one click. **Never** write a committed
  `.claude/settings.json` for a personal toggle and **never** write `~/.claude.json`.
- **Reads:** fold all five sources replace-by-key, resolve the 4-state status per server, tag
  provenance, and scan `headers`/`env` for hardcoded credentials.
- **Writes:** ccstack writes **project `.mcp.json`** definitions and the two documented settings
  files above through the same conflict-aware, minimal JSON mutation path. Add/
  remove a user- or local-scope server by **shelling out to `claude mcp add|remove`**, which owns
  and serializes its own writes.
- **Update / disable:** Project, User, and Local definitions expose the same high-level actions in
  their respective scope views: add, edit, enable/disable, and remove. Project edits use the
  lossless JSON writer. Simple User/Local edits use a reviewed Claude CLI replacement with a
  rollback attempt. Definitions containing hidden environment, headers, OAuth, timeout,
  always-load, WebSocket, or unknown fields remain non-editable because the CLI cannot reconstruct
  them without possible data loss. Managed, plugin, connector, invalid, shadowed, suppressed, or
  externally policy-blocked rows name the unavailable action's reason.
- **No `.ccstack/` state:** Claude's own settings already represent the choice with the right
  scope and precedence. A second registry would drift from the actual runtime configuration.

## Honest constraints

- **`~/.claude.json` is 206 KB, secret-bearing, concurrently rewritten, and schema-unstable
  (`migrationVersion: 13`).** It mixes ~6 config keys with `oauthAccount`, `userID`/`machineID`,
  and `lastSessionFirstPrompt` (**verbatim prompt text**). A naive read-modify-write races the live
  CLI and destroys fields. ccstack **must never write it** (D3), and must exclude it from any backup
  or export.
- **Ship the hardcoded-credential lint.** Two of four real project files here
  (`sample-workspace`, and per the format research `sample-monorepo` historically) carry literal bearer tokens in
  `headers`. Flag any hardcoded credential and offer "extract to `${VAR}`". This is a genuine,
  present finding — not hypothetical.
- **Pending vs rejected look identical in the data** (absence vs presence in a list) but mean
  opposite things. The per-scope toggle must render `pending` distinctly.
- **`command`, `args`, and `headersHelper` are arbitrary code-execution vectors.** An editor that
  writes them must warn; an importer that copies a `.mcp.json` between scopes is an exec-privilege
  escalation and must require confirmation.
- **`claude mcp list` / `get` are side-effecting probes, not cheap reads** — they health-check every
  approved server, spawning stdio subprocesses and making network calls (several seconds with 14
  servers here). Run only on explicit user action, never on page load or in a watcher.
- **A newly policy-blocked server disappears silently** from `/mcp` and `claude mcp list` with no
  signal. "Configured but policy-blocked" is a real gap ccstack can fill (§5 restriction settings —
  none set on this machine).
- **`enabledMcpServers` / `disabledMcpServers` (no `json`) are undocumented** — read them, but do
  not write until the semantics are confirmed.

## Build status

**Inventory and scoped management are built.** The MCP screen resolves User, Local, Project,
Plugin, Managed, and connector sources; separates groups; shows provenance, transport-specific
details, access, diagnostics, and redacted sensitive fields; and supports:

- Project create, edit, remove, approve, reject, and return-to-pending operations.
- User and Local add/remove through `claude mcp`, with a review step and post-operation registry
  verification.
- Responsive add and detail surfaces for desktop and small screens.

Connection probing remains deliberately manual and is not run on page load. Plugin, Managed, and
claude.ai connector definitions remain read-only. Advanced credential fields are inventoried and
redacted but are not accepted by the quick-add form.

## Source

`docs/formats/mcp.md` (§2 precedence, §3 `ServerDef`, §4 trust gate, §6 write-safety, §7 CLI, §8
effect timing). `app/server/src/core/surface.ts` (`"mcp-project"` → EditableConfig; `"claude-json"`
→ ReadOnlyPolicy). Decisions D3 (never write `~/.claude.json`), D7 (drift → Audit). Real data:
`~/.claude.json` `mcpServers`; `{sample-workspace,sample-monorepo,sample-service,sample-notes}/.mcp.json`.

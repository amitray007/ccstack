# Format Reference — MCP Servers

> Validated 2026-07-20 against Claude Code **2.1.215** on this machine.
> Docs: <https://code.claude.com/docs/en/mcp> · <https://code.claude.com/docs/en/managed-mcp>
> Everything below marked "verified" was read from live files or produced by a read-only CLI run.

---

## 1. Config locations

Five places can define an MCP server. All use the same `{"mcpServers": {…}}` envelope.

| # | Scope | File | Shape | Shared | Verified on this machine |
|---|-------|------|-------|--------|--------------------------|
| 1 | **Local** (per-project, private) | `~/.claude.json` → `projects["<abs cwd>"].mcpServers` | `{name: ServerDef}` | no | yes — 4 projects carry entries |
| 2 | **Project** (team) | `<project>/.mcp.json` | `{"mcpServers": {name: ServerDef}}` | yes, via VCS | yes — 4 files under `~/code/projects/*` |
| 3 | **User** (all projects) | `~/.claude.json` → top-level `mcpServers` | `{name: ServerDef}` | no | yes — `node_repl`, `tui-mcp` |
| 4 | **Plugin** | `<plugin-root>/.mcp.json`, or `mcpServers` inline in `.claude-plugin/plugin.json` | same envelope | with plugin | yes — `~/.claude/plugins/marketplaces/shopify-ai-toolkit/.mcp.json` |
| 5 | **Managed** (enterprise) | macOS `/Library/Application Support/ClaudeCode/managed-mcp.json` · Linux/WSL `/etc/claude-code/managed-mcp.json` · Windows `C:\Program Files\ClaudeCode\managed-mcp.json` | same envelope | org-wide | **absent here** — `/Library/Application Support/ClaudeCode/` does not exist |

Plus **claude.ai connectors**, which are not files at all: they arrive from the account. Nine
are live here (`claude.ai Gmail`, `claude.ai Notion`, …), tracked in `~/.claude.json` under
`claudeAiMcpEverConnected` (a list of names). ccstack cannot configure these from disk — it can
only deny them via settings.

### `~/.claude/mcp.json` — LEGACY, NOT LIVE

`/Users/example/.claude/mcp.json` exists (358 bytes, mtime 2025-04-25) and contains one stdio
server `tolaria`. **It is dead config.** Evidence: `claude mcp list` run from
`/Users/example/code/projects/sample-workspace` lists 14 servers and `tolaria` is not among them; it appears
in no documentation page. It is a residue of a pre-2.x layout or a third-party tool.
**ccstack must not read or write this path**, and should surface it in a "stale config" report
rather than treat it as a source.

### `~/.claude/mcp-needs-auth-cache.json` — runtime cache

Flat map `{serverKey: {"timestamp": <epoch ms>}}` recording servers that reported needing OAuth.
Keys use the *registered* server name, so plugin servers appear scoped:
`"plugin:productivity:slack"`, `"plugin:marketing:canva"`, alongside bare names like `"composio"`.
**Read-only signal** for ccstack ("this server needs `claude mcp login`"). Never write it.

---

## 2. Scope precedence and merge semantics

From the docs, verbatim: *"When the same server is defined in more than one place, Claude Code
connects to it once, using the definition from the highest-precedence source. The entire server
entry from that source is used; **fields are not merged across scopes**."*

```
1. Local     (~/.claude.json → projects[cwd].mcpServers)   ← highest
2. Project   (.mcp.json)
3. User      (~/.claude.json → mcpServers)
4. Plugin-provided
5. claude.ai connectors                                    ← lowest
```

Two different matching rules, and this trips people up:

- **Scopes 1–3 match duplicates by name.** Same key ⇒ same server ⇒ highest scope wins whole.
- **Plugins and connectors match by endpoint** (URL or command). A plugin server pointing at a
  URL already claimed by a higher scope is dropped as a duplicate even under a different name.

If `managed-mcp.json` exists, it takes **exclusive** control: only its servers load, everything
in scopes 1–4 is suppressed, and `claude mcp add` fails with
`Cannot add MCP server: enterprise MCP configuration is active and has exclusive control over MCP servers`.
Connectors are also suppressed unless managed settings set `"allowAllClaudeAiMcps": true`.

**ccstack implication:** the "effective MCP config" view is a *replace-by-key* fold, not a deep
merge. Provenance is per-server, never per-field. Render a shadowed server as struck-through with
its winning source named.

---

## 3. `ServerDef` schema by transport

`type` is optional and defaults to `stdio`. Verified live: `sample-service/.mcp.json` omits `type` entirely
and works.

### stdio

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `type` | `"stdio"` | no | default when absent |
| `command` | string | **yes** | executable path or name on `PATH` |
| `args` | string[] | no | argv after `command` |
| `env` | `{string: string}` | no | added to the child process env |
| `timeout` | int (ms) | no | per-tool-call wall clock. Values `<1000` ignored → falls through to `MCP_TOOL_TIMEOUT` (default ≈28h). v2.1.162+ |
| `alwaysLoad` | bool | no | load all tools into context at startup; blocks startup up to the 5s connect timeout. v2.1.121+ |

### http / sse / ws

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `type` | `"http"` \| `"sse"` \| `"ws"` | **yes** | no default; omitting it means stdio |
| `url` | string | **yes** | `ws` uses `wss://`. An **empty** `url` renders as `not configured` and is not connected (deliberate plugin placeholder pattern; v2.1.208+) |
| `headers` | `{string: string}` | no | static auth headers |
| `headersHelper` | string (shell cmd) | no | run at connect time, stdout JSON merged into headers. 10s timeout, runs in a shell from session cwd. **Only runs after workspace trust is accepted** at project/local scope |
| `oauth` | object | no | `{clientId?, clientSecret?, callbackPort?, scopes?, ...}`. `scopes` is one space-separated string (RFC 6749 §3.3) |
| `timeout`, `alwaysLoad` | | no | as above |

`ws` accepts the same fields as `http` but supports neither OAuth nor `claude mcp add --transport`
— it must be created via `add-json` or hand-edited.

**Security note for ccstack:** `command`, `args`, and `headersHelper` are arbitrary code execution
vectors. A ccstack editor that writes these must render an explicit warning; a ccstack *importer*
that copies a `.mcp.json` between scopes is effectively an exec-privilege escalation and should
require confirmation.

### Environment variable interpolation

Syntax: `${VAR}` and `${VAR:-default}`. Expanded in **`command`, `args`, `env`, `url`, `headers`**
(and `headersHelper` for plugins, v2.1.195+).

Unset with no default is **not** an error: the config loads, `claude mcp list` prints a
missing-variable warning, and the literal `${VAR}` text is passed through unexpanded.

Live examples (redacted) from `/Users/example/code/projects/sample-monorepo/.mcp.json`:

```json
{
  "mcpServers": {
    "shopify-dev-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@shopify/dev-mcp@latest"],
      "env": {}
    },
    "google-dev-knowledge": {
      "type": "http",
      "url": "https://developerknowledge.googleapis.com/mcp",
      "headers": { "X-Goog-Api-Key": "${GOOGLE_DEVELOPER_KNOWLEDGE_API_KEY}" }
    },
    "posthog": {
      "type": "http",
      "url": "https://mcp.posthog.com/mcp",
      "headers": { "Authorization": "Bearer <REDACTED — a real token is committed here>" }
    }
  }
}
```

> **Real finding, worth a ccstack feature:** two of the four project `.mcp.json` files on this
> machine (`sample-monorepo`, `sample-workspace`) contain **literal bearer tokens in `headers`**, not `${VAR}`
> references. ccstack should ship a lint that flags a hardcoded credential in any `.mcp.json` and
> offers "extract to `${VAR}`". This is the single highest-value safety check in this surface.

Plugin-only placeholders: `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`, `${CLAUDE_PROJECT_DIR}`.
Note the asymmetry — plugins substitute `${CLAUDE_PROJECT_DIR}` directly, but a project/user
`.mcp.json` must write `${CLAUDE_PROJECT_DIR:-.}` because that variable is set in the *server's*
environment, not Claude Code's own.

### Plugin server naming

A plugin server registers as `plugin:<plugin-name>:<server-name>`. Its tools are callable as
`mcp__plugin_<plugin-name>_<server-name>__<tool-name>`, with every character outside `[A-Za-z0-9_-]`
replaced by `_`. A permission rule or hook matcher written against the bare
`mcp__<server-name>__.*` **never fires** for a plugin server. ccstack's permission editor must
generate the fully scoped form.

---

## 4. The trust gate — how project `.mcp.json` approval is recorded

This is the mechanism ccstack must drive to toggle project MCP servers, so here is the
ground truth, with a live demonstration.

### The flags

In `~/.claude.json` → `projects["<abs path>"]`, present on **all 58 project entries here**:

| Key | Type | Meaning |
|-----|------|---------|
| `enabledMcpjsonServers` | string[] | server names from `.mcp.json` explicitly **approved** |
| `disabledMcpjsonServers` | string[] | server names from `.mcp.json` explicitly **rejected** |
| `hasTrustDialogAccepted` | bool | workspace trust granted for this folder |
| `hasClaudeMdExternalIncludesApproved` | bool | separate gate for `@import`s outside the project |
| `hasClaudeMdExternalIncludesWarningShown` | bool | whether that dialog has been shown |
| `mcpServers` | object | the local-scope server map (§1 row 1) |
| `mcpContextUris` | array | MCP resource URIs pinned into context |
| `allowedTools` | string[] | per-project tool allowlist |

There is also a **settings**-side pair, `enabledMcpjsonServers` / `disabledMcpjsonServers`, plus
`enableAllProjectMcpServers` (bool), readable from any settings file. Approval can therefore live
in *either* `~/.claude.json` *or* a settings file — ccstack must check both.

Two **different, rarer** keys also exist in `projects[…]` and must not be confused with the above:

| Key | Seen on | Live values |
|-----|---------|-------------|
| `disabledMcpServers` | 2 projects | `sample-app: ["node_repl"]` — disables a **user-scope** server for this project |
| `enabledMcpServers` | 2 projects | `sample-untracked: ["computer-use"]`, `sample-docs: ["computer-use"]` |

Note the missing `json` infix. `*McpjsonServers` gates `.mcp.json` (project-scope) servers;
`*McpServers` toggles already-configured servers (user-scope/connectors) per project. Getting
these two confused would make ccstack's toggle silently no-op. **This distinction is not
documented anywhere I could find** — see §8.

### Live demonstration of the gate

Every one of the 58 `projects[…]` entries here has `enabledMcpjsonServers: []` and
`disabledMcpjsonServers: []` — completely empty, despite four projects having `.mcp.json` files.
Running `claude mcp list` from `/Users/example/code/projects/sample-workspace`:

```
loco:            loco mcp serve --channel-topics pr-review.dispatch  - ⏸ Pending approval (run `claude` to approve)
github:          https://api.githubcopilot.com/mcp/ (HTTP)           - ✔ Connected
sentry:          https://mcp.sentry.dev/mcp (HTTP)                   - ✔ Connected
shopify-dev-mcp: npx -y @shopify/dev-mcp@1.14.2                      - ✔ Connected
```

So: **empty arrays ⇒ pending, not approved.** Absence from both lists is a real third state, not
a default-allow. Yet three of `sample-workspace`'s four `.mcp.json` servers show Connected — because they are
*also* defined at a higher scope or arrive as connectors, and the winning definition needed no
`.mcp.json` approval. `loco` exists only in `.mcp.json`, so it alone is gated.

**ccstack must model server status as a 4-state enum, not a boolean:**
`approved` (in `enabledMcpjsonServers`) · `rejected` (in `disabledMcpjsonServers`) ·
`pending` (in neither, and `.mcp.json` is its winning source) · `not-gated` (its winning
definition comes from local/user/plugin/managed scope).

### Trust interactions (v2.1.196+, v2.1.207+)

- `claude mcp list` / `get` read `.mcp.json` approvals **only from files not checked into the
  repo**, until the workspace is trusted. A cloned repo cannot self-approve: an
  `enabledMcpjsonServers` or `enableAllProjectMcpServers` committed to `.claude/settings.json`
  is **ignored in an untrusted folder** and the server stays `⏸ Pending approval`.
- Approvals that apply even in an untrusted folder: `~/.claude/settings.json`, managed settings,
  `--settings`.
- An untracked `.claude/settings.local.json` approves only after a trust dialog for that folder
  or a parent (Claude runs `git` to test trackedness, and only does so in a trusted folder).
  Exception: your config home (`$HOME`, or `CLAUDE_CONFIG_DIR`'s parent).
- `disabledMcpjsonServers` in **any** settings file rejects the server unconditionally.
- `claude mcp reset-project-choices` clears both lists for the current project.

**ccstack rule:** to approve a project server, write the name into `enabledMcpjsonServers` in
`~/.claude/settings.json` (user scope — always honored, never committed) or into the project's
`.claude/settings.local.json` (gitignored). **Do not** write it into a committed
`.claude/settings.json`: it will be ignored in untrusted clones and is a supply-chain footgun for
teammates. Writing it into `~/.claude.json` is possible but see §6.

---

## 5. Restriction settings (enterprise policy)

Keys live in any settings file (`~/.claude/settings.json`, `.claude/settings*.json`,
managed). None are set on this machine — verified: `~/.claude/settings.json` has keys
`agentPushNotifEnabled, alwaysThinkingEnabled, effortLevel, enabledPlugins, env,
extraKnownMarketplaces, hooks, inputNeededNotifEnabled, model, permissions,
remoteControlAtStartup, skipDangerousModePermissionPrompt, skipWorkflowUsageWarning, verbose,
voiceEnabled, worktree` — no MCP restriction keys.

| Key | Type | Merge | Notes |
|-----|------|-------|-------|
| `allowedMcpServers` | entry[] | merges from all sources **unless** `allowManagedMcpServersOnly` | **unset ≠ `[]`**: unset = allow all; `[]` = allow none |
| `deniedMcpServers` | entry[] | always merges from all sources | `[]` blocks nothing; nothing overrides a deny match |
| `allowManagedMcpServersOnly` | bool | managed sources only | drops non-managed allowlists; denylists still merge |
| `allowAllClaudeAiMcps` | bool | managed sources only | loads connectors alongside `managed-mcp.json` (v2.1.149+) |
| `disableClaudeAiConnectors` | bool | any-source-**true** wins | a project `false` cannot re-enable what user/policy `true` disabled |

Each allow/deny entry is an object with exactly one key:

| Key | Matching |
|-----|----------|
| `serverUrl` | `*` wildcards anywhere incl. scheme. Host match is case-insensitive and ignores trailing FQDN dot; **paths stay case-sensitive**. A pattern with no path matches any path |
| `serverCommand` | string[], **exact, every arg in order**. `["npx","-y","s"]` ≠ `["npx","s"]` ≠ `["npx","-y","s","--flag"]` |
| `serverName` | literal, no wildcards, never expanded. In `allowedMcpServers` restricted to `[A-Za-z0-9_-]`; in `deniedMcpServers` any non-empty string (v2.1.182+), so connectors are blockable by display name |

`serverUrl` and `serverCommand` values go through `${VAR}` expansion on *both* sides before
matching; `serverName` does not.

Evaluation order (applies to managed servers too):
1. merge lists across sources (allowlist collapses to managed-only if `allowManagedMcpServersOnly`)
2. **denylist check** — any match blocks, nothing overrides
3. **allowlist check** — if unset anywhere, all pass. If set: a remote server needs a `serverUrl`
   match, and a `serverName` match counts *only if the allowlist contains no `serverUrl` entries
   at all*. Symmetrically for stdio and `serverCommand`.

That last rule is subtle and a good ccstack "explain why this is blocked" feature: adding one
`serverUrl` entry silently invalidates every `serverName` entry for remote servers.

When a previously-working server is newly blocked, **the user gets no signal** — it silently
disappears from `/mcp` and `claude mcp list`. ccstack showing "configured but policy-blocked"
fills a real gap.

---

## 6. Writing config safely — and whether ccstack should write `~/.claude.json` at all

### The hazard

`/Users/example/.claude.json` is **206,793 bytes** with 96 top-level keys, of which perhaps six
are config. The rest is live application state: `oauthAccount` (19 fields incl. account identity),
`userID` and `machineID` (64-char hashes), `cachedGrowthBookFeatures` (419 entries),
`tipsHistory`, `numStartups: 2785`, `promptQueueUseCount: 6301`, and per-project telemetry
(`lastCost`, `lastTotalInputTokens`, `lastSessionId`, `lastSessionFirstPrompt` — which contains
**verbatim prompt text**).

Three properties make it hostile to external writers:

1. **Secret-bearing.** OAuth account data. A ccstack backup of this file is a credential backup.
2. **Concurrently rewritten.** The running CLI rewrites it constantly — counters bump every
   startup and every prompt. A naive read-modify-write races and **destroys** any field the CLI
   changed between the read and the write. With 2785 startups recorded, the window is not
   theoretical.
3. **Schema-unstable.** `migrationVersion: 13` — the file has been migrated 13 times. Keys ccstack
   preserves blindly today may be rewritten by a future CLI.

### Recommendation: ccstack should NOT write `~/.claude.json`

Read it, never write it. Every MCP mutation ccstack needs has a safer equivalent:

| Intent | Don't | Do |
|--------|-------|-----|
| Approve/reject a project `.mcp.json` server | edit `projects[p].enabledMcpjsonServers` | write `enabledMcpjsonServers` / `disabledMcpjsonServers` into `~/.claude/settings.json` or the project's gitignored `.claude/settings.local.json` — both are honored, small, and ccstack-owned |
| Add/remove a user- or local-scope server | edit `mcpServers` | shell out to `claude mcp add --scope user\|local` / `claude mcp remove`; the CLI owns the file and serializes its own writes |
| Update a simple user- or local-scope server | rewrite `mcpServers` | review a Claude CLI remove-and-add replacement and attempt to restore the previous representable definition if the add fails; refuse when hidden or unsupported fields could be lost |
| Add/remove a project server | — | write `<project>/.mcp.json` directly. It is small, single-purpose, git-tracked, and ccstack-owned. **This is the one MCP file ccstack should freely write.** |
| Disable/enable a configured server without removing it | edit undocumented project state | add/remove an exact `deniedMcpServers` name rule in user `settings.json` or project-private `settings.local.json`; use the `*McpjsonServers` access arrays for shared project definitions |
| Reset approvals | hand-clear arrays | `claude mcp reset-project-choices` |

This matches the spec's "config files only" posture and keeps ccstack's blast radius to files a
human would happily `git diff`.

### If a direct write ever becomes unavoidable

Required, all of them: (a) `flock`/`O_EXCL` lockfile; (b) re-read immediately before write, inside
the lock; (c) preserve unknown keys byte-faithfully — never round-trip through a typed struct;
(d) write to `~/.claude.json.ccstack.tmp` in the **same directory** and `rename()` (atomic on the
same filesystem — a `/tmp` staging file plus `mv` across devices is a copy, not atomic);
(e) `fsync` before rename; (f) abort if the file changed since the read; (g) refuse entirely while
any `claude` process is running. Backups of this file must be treated as secret material and
excluded from any ccstack export.

### Writing `.mcp.json` safely

Ordinary but non-trivial: preserve key order and formatting where possible (it is checked into
git — a reformat is a noisy diff for the whole team), write atomically via same-dir temp +
rename, and validate against §3 before writing. ccstack should render a real diff before applying,
per the Errata screen.

---

## 7. `claude mcp` CLI inventory

Verified by running `claude mcp --help` and each subcommand's `--help` on 2.1.215.

| Subcommand | Read-only? | Flags |
|------------|-----------|-------|
| `list` | **yes** (but connects) | none |
| `get <name>` | **yes** (but connects) | none |
| `add <name> <commandOrUrl> [args...]` | no | `-s/--scope <local\|project\|user>` (default `local`), `-t/--transport <stdio\|sse\|http>`, `-e/--env KEY=value…`, `-H/--header "K: V"…`, `--client-id`, `--client-secret` (prompts, or `MCP_CLIENT_SECRET`), `--callback-port <port>` |
| `add-json <name> <json>` | no | same scope flags; the only way to author `ws`, `oauth`, `timeout`, `alwaysLoad`, `headersHelper` from the CLI |
| `add-from-claude-desktop` | no | Mac/WSL only |
| `remove <name>` | no | `-s/--scope` — if omitted, removes from whichever scope has it |
| `login <name>` | no (writes creds) | `--no-browser` (prints the auth URL, for SSH/headless) |
| `logout <name>` | no | clears stored OAuth creds |
| `reset-project-choices` | no | clears approved+rejected `.mcp.json` choices for this project |
| `serve` | n/a | runs Claude Code *as* an MCP server |

**Caveat on "read-only":** `list` and `get` are non-mutating with respect to config, but they
**health-check every approved server** — they spawn stdio subprocesses and make network calls.
Running `claude mcp list` from a ccstack request handler executes user-configured commands.
Treat it as an expensive, side-effecting probe: run it on explicit user action, never on page
load or in a file-watcher callback. `list` took several seconds here with 14 servers.

Note `add --scope` values are `local|project|user` — the *MCP* scope names, which do not line up
with settings-file scope names. `local` means "`~/.claude.json` under this project's path", which
is confusingly *not* `.claude/settings.local.json`.

---

## 8. Effect timing

| Change | Takes effect |
|--------|--------------|
| any `.mcp.json` edit | **new session** |
| `~/.claude.json` `mcpServers` edit | **new session** |
| approval flags (`enabledMcpjsonServers`) | **new session** |
| enable/disable a plugin's MCP servers | `/reload-plugins` within the session |
| `claude mcp add/remove` | affects the **next** session, not the running one |
| `managed-mcp.json` deployment | next session; previously-working servers vanish silently |

There is no live reload for MCP. Every mutating MCP control in ccstack needs the
"needs new session" effect-status chip. Plugin MCP servers are the one exception and should get a
distinct "`/reload-plugins`" chip.

---

## 9. Doc-vs-reality discrepancies and unverified items

**Confirmed discrepancies / undocumented behavior:**

1. **`enabledMcpServers` / `disabledMcpServers` (no `json` infix) in `projects[…]` are
   undocumented.** They exist in live data (4 projects) and are clearly distinct from
   `*McpjsonServers`. Inferred meaning: per-project on/off for servers configured elsewhere
   (`sample-app` disables the user-scope `node_repl`; `sample-untracked` enables `computer-use`). **Inferred,
   not verified** — verifying would require mutating live config, which was out of scope.
   ccstack should read them but not write them until the semantics are confirmed.

2. **`~/.claude/mcp.json` is undocumented and inert.** Documented nowhere; its `tolaria` server
   does not appear in `claude mcp list`. Treat as legacy residue (§1).

3. **`mcpContextUris`** appears on all 58 project entries, always `[]` here. Undocumented on the
   MCP page. Presumably pinned MCP resource URIs. Not exercised.

4. **`claudeAiMcpEverConnected`** (top-level, 9 entries) — undocumented; a list of connector names
   ever connected. Useful to ccstack for listing connectors while offline.

5. The docs describe the trust gate in terms of *settings* keys, while the live per-project state
   lives in `~/.claude.json`. Both are read. The docs never state the precedence between a
   `projects[p].enabledMcpjsonServers` entry and a settings-file entry of the same name.
   **Unverified.** ccstack should display both and warn when they disagree rather than guess.

**Unverified because verification requires mutation** (deliberately not tested, per the read-only
constraint): the exact write path `claude mcp add --scope project` takes when `.mcp.json` already
exists (does it preserve formatting?); whether approving via `~/.claude/settings.json`
`enabledMcpjsonServers` is honored identically to the interactive dialog; `managed-mcp.json`
behavior end-to-end (no managed directory exists on this machine).

**Not reproducible here:** anything managed/enterprise (§5, §1 row 5) — no managed settings, no
`managed-mcp.json`, no MDM. All §5 content is from docs only.

---

## 10. What this changes for ccstack

1. **`.mcp.json` is the only MCP file ccstack should write.** `~/.claude.json` is read-only;
   mutations go through settings files or the `claude mcp` CLI (§6).
2. **Server status is a 4-state enum**, not a toggle (§4). The UI's per-scope toggle must render
   `pending` distinctly from `rejected` — they look identical in the data (absence vs. presence in
   a list) but mean opposite things to the user.
3. **Toggling a project MCP server = writing a settings file**, not touching `.mcp.json`. Default
   target: `~/.claude/settings.json` (always honored, never committed).
4. **Effective config is a replace-by-key fold with two matching rules** (name for scopes 1–3,
   endpoint for plugins/connectors) — not a deep merge (§2).
5. **Ship the hardcoded-credential lint** (§3). Two of four real project files on this machine
   have committed bearer tokens. This is a genuine, present security finding, not a hypothetical.
6. **`claude mcp list` is a side-effecting probe**, not a cheap read (§7). Never call it
   automatically.

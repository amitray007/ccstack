# Format reference — LSP servers

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: official docs + the 2.1.215 Mach-O binary (`strings -a`, 11 `.lsp.json`
> references) + the live corpus (12 LSP plugins in the cached
> `claude-plugins-official` marketplace; `rust-analyzer-lsp` and `swift-lsp`
> installed and enabled). **Everything read-only.**
>
> This deepens `docs/formats/plugins.md` §3.6. Where the two disagree, this file wins —
> §7 lists the corrections.

Doc sources:
- https://code.claude.com/docs/en/plugins-reference (`lspServers` in the manifest)
- The binary's own zod schema, which is more complete than any published doc (§2).

---

## 1. What an LSP server is here

Claude Code embeds a **Language Server Protocol client**. A configured LSP server is
spawned as a subprocess, fed `textDocument/*` notifications as Claude reads and edits
files, and queried for navigation (`goToDefinition`, hover, references). Its
`publishDiagnostics` output is injected back into the agent's context after edits — so
the model sees compiler errors it caused without running a build.

**LSP servers are a plugin-only surface.** There is no `~/.claude/lsp.json`, no
`settings.json` key that defines a server, and no project-level `.lsp.json` that is read
outside a plugin. Verified: every one of the binary's `.lsp.json` references is inside
the plugin-component loader, and the four load-error strings all name a plugin —

```
LSP config validation failed for .lsp.json in plugin <name>
Failed to read/parse .lsp.json in plugin <name>
Failed to read/parse .lsp.json file in plugin <name>
Path to .lsp.json configuration file relative to plugin root
```

**Consequence for ccstack: to add an LSP server, a user must install or author a plugin.**
There is no lighter-weight scope. Confidence: **High** (exhaustive string search plus
schema location).

## 2. Where `lspServers` is declared — three forms, one union

`lspServers` is a top-level key in `.claude-plugin/plugin.json`. The binary's schema
(`iKm`) accepts a three-way union:

| Form | Value | Meaning |
|---|---|---|
| **Path** | `"./.lsp.json"` | Path to a JSON file relative to plugin root, containing the server map |
| **Inline object** | `{ "<name>": {…} }` | Server configs keyed by server name |
| **Array** | `[path \| object, …]` | Mixed list of paths and inline objects, merged |

Extracted verbatim from the 2.1.215 binary:

```js
lspServers: S.union([
  pvt().describe("Path to .lsp.json configuration file relative to plugin root"),
  S.record(S.string(), FGt()).describe("LSP server configurations keyed by server name"),
  S.array(S.union([
    pvt().describe("Path to LSP configuration file"),
    S.record(S.string(), FGt()).describe("Inline LSP server configurations"),
  ])).describe("Array of LSP server configurations (paths or inline definitions)"),
])
```

When the key is **absent**, `.lsp.json` at the plugin root is loaded if present. So the
file is a convention-over-configuration default, not a required declaration.

> **Path traversal is blocked.** The resolver (`NOt`) resolves the candidate against the
> plugin root and returns `null` if the relative path starts with `..` or resolves
> absolute. A `.lsp.json` outside the plugin root cannot be referenced. Confidence:
> **High** (function read directly).

### 2.1 Also valid in a marketplace entry — and that is where the live examples are

`lspServers` appears in `marketplace.json` plugin entries too, and on this machine
**that is the only place real definitions exist**. The 12 official LSP plugins ship
**only `README.md` and `LICENSE`** — no `plugin.json`, no `.lsp.json`:

```
$ ls -a ~/.claude/plugins/marketplaces/claude-plugins-official/plugins/rust-analyzer-lsp
.  ..  LICENSE  README.md
```

The definition lives in the marketplace manifest at
`/Users/maverick/.claude/plugins/marketplaces/claude-plugins-official/.claude-plugin/marketplace.json`:

```json
{
  "name": "rust-analyzer-lsp",
  "description": "Rust language server for code intelligence and analysis",
  "version": "1.0.0",
  "author": { "name": "Anthropic", "email": "support@anthropic.com" },
  "source": "./plugins/rust-analyzer-lsp",
  "category": "development",
  "strict": false,
  "lspServers": {
    "rust-analyzer": {
      "command": "rust-analyzer",
      "extensionToLanguage": { ".rs": "rust" }
    }
  }
}
```

A richer live example, same file — `clangd-lsp`, the only official one using `args` and
a multi-extension map:

```json
{
  "name": "clangd-lsp",
  "source": "./plugins/clangd-lsp",
  "lspServers": {
    "clangd": {
      "command": "clangd",
      "args": ["--background-index"],
      "extensionToLanguage": {
        ".c": "c",   ".h": "c",
        ".cpp": "cpp", ".cc": "cpp", ".cxx": "cpp",
        ".hpp": "cpp", ".hxx": "cpp",
        ".C": "cpp", ".H": "cpp"
      }
    }
  }
}
```

> **ccstack must read `lspServers` from both the plugin manifest and the marketplace
> entry.** A scanner that only walks `plugin.json` files reports **zero** LSP servers on
> this machine while two are live. This is the single most likely LSP scanning bug.
> Confidence: **High** (directly observed; the plugin dirs are genuinely manifest-less).

Note `.C` and `.H` above: keys are matched **case-insensitively** (§4), so on a
case-insensitive filesystem these are redundant with `.c`/`.h` and, worse, they are
duplicate keys after lowercasing — the later entry wins silently.

## 3. Server definition schema (`FGt`)

Every field below is from the binary's `S.strictObject` — **`strictObject` means unknown
keys are a hard validation error**, unlike the plugin manifest's tolerant top level
(`plugins.md` §2.7). Confidence: **High** for every row.

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `command` | string, min 1 | **yes** | — | Executable. **Must not contain a space unless it starts with `/`** — see §3.1 |
| `extensionToLanguage` | record<string,string>, **≥1 entry** | **yes** | — | Extension → LSP language ID. Both the file-type set and the language set are *derived from this*; there is no separate `languages` field |
| `args` | string[] | no | — | Argv after `command` |
| `transport` | `"stdio" \| "socket"` | no | `"stdio"` | |
| `env` | record<string,string> | no | — | Extra env for the subprocess |
| `initializationOptions` | unknown | no | — | Passed in the LSP `initialize` request |
| `settings` | unknown | no | — | Pushed via `workspace/didChangeConfiguration` |
| `workspaceFolder` | string | no | session cwd | Workspace root reported to the server |
| `startupTimeout` | positive int (ms) | no | — | Max wait for startup |
| `shutdownTimeout` | positive int (ms) | no | — | Max wait for graceful shutdown. **v2.1.205+** |
| `restartOnCrash` | boolean | no | `true` | **v2.1.205+** |
| `maxRestarts` | non-negative int | no | — | Restart attempts before giving up |
| `diagnostics` | boolean | no | `true` | `false` keeps navigation but **suppresses diagnostic injection into context** |

`diagnostics` is the one field with a token-cost story, and the binary states it plainly:
*"Whether to push publishDiagnostics into the agent context after edits. Set to false to
keep LSP navigation (goToDefinition, hover, etc.) but suppress automatic diagnostic
injection."* For a noisy server on a large repo this is the knob that matters — worth
surfacing in ccstack's editor rather than burying as "advanced".

### 3.1 The `command` space rule is a real trap

```js
command: S.string().min(1).refine(e => {
  if (e.includes(" ") && !e.startsWith("/")) return false
  return true
}, { message: "Command should not contain spaces. Use args array for arguments." })
```

`"typescript-language-server --stdio"` is **rejected**; `"typescript-language-server"` +
`args: ["--stdio"]` is correct. But an absolute path *may* contain spaces
(`/Applications/My App/bin/ls`) because the `startsWith("/")` escape hatch allows it.
ccstack should validate this client-side and show the binary's own message — it is the
most likely hand-authoring error, and the plugin otherwise fails to load with the error
only visible in `claude --debug`.

### 3.2 Runtime re-validation is looser than the schema

At launch time the server manager re-checks only two fields, throwing per-server:

```
Server <name> missing required 'command' field
Server <name> missing required 'extensionToLanguage' field
```

So a config that bypassed schema validation still fails closed on these two. Everything
else is best-effort.

## 4. Language and file-type mapping

`extensionToLanguage` is the whole mapping model. There is no reverse
`languageToExtension`, no glob patterns, and no filename matching (a bare `Makefile` or
`Dockerfile` cannot be mapped — extensions only). Confidence: **High** (no such strings
exist in the binary).

**Keys are lowercased before matching.** From the conflict detector:

```js
for (let a of Object.keys(i.extensionToLanguage)) {
  let l = a.toLowerCase(), c = r.get(l)
  …
}
```

### 4.1 Extension conflicts — first wins, loudly

Servers are keyed internally as `plugin:<pluginName>:<serverName>`. When two **enabled**
plugins both claim an extension, the first registered wins and the other never starts for
those files. The binary emits a structured `lsp-extension-conflict` diagnostic, and the
user-facing remediation differs by case:

| Case | Message |
|---|---|
| Two servers in the **same** plugin | `Plugin "<p>" declares two LSP servers for <ext> — remove or reorder "<server>" in its lspServers config` |
| Two **different** plugins | `Disable plugin "<other>" to use this plugin's LSP server for <ext> files, or disable "<p>" to silence this warning` |

There is also a runtime warning: `LSP: extension <ext> already handled by "<a>"; "<b>"
will not be used for <ext> files`.

> "First registered" is **not** a documented, stable order — it follows plugin load
> order. **ccstack must report the conflict, never predict the winner.** This matches the
> rule already established for colliding agent names (`README.md` §1.5).
> Confidence: **High** that the conflict is detected and reported; **Low** on any
> deterministic tie-break.

## 5. Launch and lifecycle

Reconstructed from the LSP server manager (`[LSP SERVER MANAGER]` log tags and
surrounding code). Confidence: **High** on the ordering, **Medium** on exact eviction
thresholds (not stated as a constant I could pin).

1. **Load.** `getAllLspServers` collects servers across all enabled plugins, logging
   `Loaded N LSP server(s) from plugin: <name>` per plugin, then
   `Total LSP servers loaded: N`. Failures are per-plugin and non-fatal:
   `N error(s) loading LSP servers from plugin: <name>`.
2. **Lazy start.** Servers are **not** all spawned at session start. `getServerForFile` →
   `ensureServerStarted` spawns on **first file touch of a matching extension**. A plugin
   whose language never appears in a session costs nothing.
3. **Document sync.** `openFile` / `changeFile` / `saveFile` map to `textDocument/did*`.
   Documents are evicted under memory pressure with a `textDocument/didClose`
   (`LSP: Sending didClose for evicted document <uri>`).
4. **Crash handling.** `lsp_server_crashed` telemetry fires; `restartOnCrash` (default
   `true`) respawns up to `maxRestarts`.
5. **Failure is isolated.** A server that fails to initialize is skipped and **does not
   claim its extensions**, letting a lower-priority server take them (v2.1.205+; before
   that a failed server still blocked others).
6. **Stop.** Servers stop at session end. `shutdownTimeout` bounds the graceful phase.

**The `command` is not resolved by Claude Code.** `rust-analyzer` must be on `PATH`.
`lspRecommendation` explicitly probes for the binary (`[lspRecommendation] Binary '<b>'
found for <p>` / `(binary '<b>' not found)`), which confirms Claude Code knows the binary
may be missing — but an installed-and-enabled plugin whose binary is absent simply fails
to start. **This is invisible drift ccstack can detect**: enabled LSP plugin + `command`
not resolvable on `PATH` = a dead server. Strong candidate for a named health check.

### 5.1 Placeholder substitution

Per `plugins.md` §4, placeholders resolve in `command`, `args`, `env`, and
`workspaceFolder` for LSP servers. The binary confirms `CLAUDE_PROJECT_DIR` handling and
reports unresolved ones:

```
Missing environment variables in plugin LSP config: <names>
```

`${user_config.KEY}` also substitutes into LSP config (per the `userConfig` schema
description — LSP is named explicitly alongside MCP and hooks). Note this **differs from
monitors**, where `${user_config.*}` is *not* available (`monitors.md` §4.1).

## 6. Settings keys — `lspRecommendation*`

Claude Code proactively suggests installing an LSP plugin when it touches a file whose
extension is covered by an uninstalled marketplace plugin. Three keys govern this. **All
three are absent from `settings.md` §3** and all three live in **`~/.claude.json`**, not
`settings.json`. Confidence: **High** — they appear in the `~/.claude.json` key list in
the binary alongside `copyOnSelect`, `respectGitignore`, etc., and one is live on this
machine.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `lspRecommendationDisabled` | boolean | absent | `true` suppresses all recommendations permanently |
| `lspRecommendationNeverPlugins` | string[] | absent | Per-plugin "never suggest this one" list |
| `lspRecommendationIgnoredCount` | number | `0` | Times the user dismissed a suggestion |

The suppression predicate, extracted verbatim:

```js
function rpS() {
  let e = bt()
  return e.lspRecommendationDisabled === !0 || (e.lspRecommendationIgnoredCount ?? 0) >= ZdS
}
var ZdS = 5
```

**So dismissing five suggestions disables recommendations permanently and silently**,
with no setting the user ever wrote. `lspRecommendationIgnoredCount` is therefore not a
harmless counter — it is a latch. Live on this machine: `lspRecommendationIgnoredCount: 1`.

Selection logic (`[lspRecommendation]` logs): resolve the file's extension → find
marketplace plugins covering it → skip if in `lspRecommendationNeverPlugins`
(`Skipping <p> (in never suggest list)`) → skip if already installed
(`Skipping <p> (already installed)`) → probe for the binary on `PATH`.

Also live and related, in `~/.claude.json`:

```json
"pluginUsageLspGraceAppliedIds": [
  "rust-analyzer-lsp@claude-plugins-official",
  "swift-lsp@claude-plugins-official"
]
```

**Runtime state, not config** — an unused-plugin reaper's grace-period ledger. LSP
plugins legitimately show zero "usage" (they are never invoked like a skill), so they get
an exemption. ccstack must **never** write this key, and should not present zero-usage
LSP plugins as removal candidates.

> `.lsp.json` and `lspServers` do **not** appear anywhere in the settings schema.
> Verified: `grep -c lspServers settings.md` → 0, and no `lsp*` key exists in the
> settings key list beyond the three above.

## 7. Doc vs reality

| # | Claim | Source | Reality on 2.1.215 | Impact |
|---|---|---|---|---|
| 1 | LSP plugins ship a `.lsp.json` | reasonable inference; `plugins.md` §3.6 implies the file | **All 12 official LSP plugins ship only README + LICENSE.** Definitions live in the *marketplace* entry | **High** — a `plugin.json`-only scanner finds 0 of 2 live servers |
| 2 | `plugins.md` §3.6 lists `.lsp.json` as the location | in-repo | Incomplete: it is a 3-way union (path / inline object / array), and absence falls back to `.lsp.json` | Medium — parser must handle all three |
| 3 | `plugins.md` §3.6 omits `diagnostics` semantics | in-repo | It gates **context injection**, not diagnostics collection — the token-cost knob | Medium |
| 4 | Unknown fields tolerated (as in the manifest top level) | `plugins.md` §2.7 | **`strictObject`** — an unknown key is a hard failure for the *server object* | Medium — do not offer arbitrary passthrough fields in an editor |
| 5 | `lspRecommendation*` keys documented | — | **Undocumented anywhere**, including `settings.md` | Medium — and one is a silent 5-strike latch |

Nothing in the official plugins-reference contradicts the binary; the gaps are omissions,
not errors.

## 8. ccstack READ / WRITE guidance

### READ

| Source | Path | Notes |
|---|---|---|
| Plugin manifests | `<plugin>/.claude-plugin/plugin.json` → `lspServers` | Resolve the 3-way union |
| Plugin `.lsp.json` | `<plugin>/.lsp.json` | Only when `lspServers` is absent or names a path |
| **Marketplace entries** | `<marketplace>/.claude-plugin/marketplace.json` → per-plugin `lspServers` | **Required** — the only live source here |
| Catalog cache | `~/.claude/plugins/plugin-catalog-cache.json` | `components.lspServers` gives server *names* per plugin cheaply, plus a full `marketplace_entry` copy. Cache — verify against the manifest |
| Recommendation state | `~/.claude.json` → the three `lspRecommendation*` keys | **Read-only** |

### WRITE

| Action | Verdict |
|---|---|
| Enable/disable an LSP server individually | **Not possible.** There is no per-server toggle. The only lever is enabling/disabling the **whole plugin** via `enabledPlugins` — ccstack-owned settings files, per `plugins.md` |
| Edit an LSP server definition | Only in a **ccstack-authored plugin**. Editing a cached marketplace plugin is destroyed on update (`${CLAUDE_PLUGIN_ROOT}` moves; old dir reaped after ~7 days) |
| Change `lspRecommendation*` | **Never.** They live in `~/.claude.json`, which ccstack must not write (`README.md` §1.3) |

**Present LSP as a read-mostly inventory + drift detector, not an editor.** The
high-value reads:

1. **Extension conflict matrix** — two enabled plugins claiming `.ts`. Report both, name
   no winner.
2. **Missing-binary check** — enabled LSP plugin whose `command` does not resolve on
   `PATH`. A silently dead server, invisible from the CLI. On this machine, verifying
   `rust-analyzer` and `sourcekit-lsp` resolve is a concrete day-one check.
3. **Case-collision check** — `extensionToLanguage` keys that collide after lowercasing
   (live example: `clangd-lsp`'s `.C`/`.c` and `.H`/`.h`).
4. **The 5-strike latch** — surface `lspRecommendationIgnoredCount >= 5` as "LSP
   suggestions are off (auto-disabled)", since the user never chose it explicitly.

Implemented in `app/server/src/core/lsp.ts` and `GET /api/lsp`. The UI separates User/Managed
installs in Global scope from Project/Local installs in Project scope, and reuses the reviewed
plugin-enable flow for the only supported write: enabling or disabling the whole providing plugin.

### Effect timing

| Change | Takes effect |
|---|---|
| Enable/disable a plugin providing LSP servers | **Next session.** Servers are collected at plugin load |
| Plugin update mid-session | Servers keep the **old** `${CLAUDE_PLUGIN_ROOT}`; `/reload-plugins` switches them (unlike monitors, which need a full restart) |
| Editing a `.lsp.json` on disk | **Next session.** No watcher on LSP config — contrast with settings, which live-reload (`merge-semantics-tests.md`) |
| First touch of a matching file | Spawns the server **within** the session (lazy start) |

Confidence: **High** on rows 1–2 (`plugins.md` §4, corroborated in the binary),
**Medium** on row 3 — no LSP config watcher exists in the binary, but I did not
empirically edit a `.lsp.json` mid-session, because doing so would have required
mutating an installed plugin.

## 9. What I could not verify

- **Whether `transport: "socket"` is actually implemented.** The enum accepts it, but I
  found no socket-connection code path distinct from stdio. Assume stdio in practice;
  do not offer `socket` as a first-class ccstack option without testing. Confidence
  that it is *accepted*: High. That it *works*: **Unknown**.
- **The exact `maxRestarts` default** when omitted. The field is optional with no
  `.default()` in the schema, so the fallback is in code I did not isolate.
- **Document eviction thresholds** driving `didClose`.
- **Live conflict behaviour.** I did not install a second `.rs` plugin to observe which
  server wins — that would have mutated the live config. The conflict-detection code is
  read directly and is unambiguous; the *winner* is not.

# Channels

> MCP servers that push external events *into* a running session · **inventory + launch-command
> generator + ccstack-owned wrappers** (org gates are policy-tier; enablement is a launch flag,
> not config) · **new session / launch flag**

> Channels are a **research preview** — the `--channels` syntax and protocol contract may change.
> Version-gate everything. **No channel is installed or enabled on this machine** (no
> `~/.claude/channels/` directory); all runtime claims come from the binary and docs.

## What it is

**A channel is an MCP server that pushes events *into* a running Claude Code session.** Ordinary
MCP servers are pull-only — Claude calls a tool when it decides to. A channel inverts that: the
server emits a notification and the text lands in Claude's context between turns, unprompted. What
makes an MCP server a channel is one capability declaration:

```ts
capabilities: { experimental: { 'claude/channel': {} } }
```

The server then emits `notifications/claude/channel`, which arrives wrapped:

```text
<channel source="webhook" severity="high" run_id="1234">
build failed on main: https://ci.example.com/run/1234
</channel>
```

`source` is set automatically from the server name; each `meta` key becomes an attribute (**keys
with hyphens are silently dropped** — identifiers only). Channels can be two-way: a conventional
`reply` tool lets Claude send back. Telegram, Discord, iMessage, and the `fakechat` demo ship in
the preview. **Events only arrive while the session is open** — a channel is an input path into a
session you already have running, not a daemon.

### The six gates — a channel silently doing nothing is the default

For a channel message to arrive, all six must hold, in order:

| # | Gate | Failure mode |
|---|---|---|
| 1 | Server declares `claude/channel` | Not a channel |
| 2 | First-party provider (not Bedrock / GCP / Foundry) | Unavailable |
| 3 | Feature rollout flag | Unavailable |
| 4 | Org policy `channelsEnabled` | **Server connects, tools work, messages silently dropped** |
| 5 | Named in `--channels` this session | Not registered |
| 6 | On the effective allowlist | Not registered |

**Gate 4 is the cruel one** — everything looks healthy; only the inbound messages vanish. This is
precisely the class of invisible drift ccstack exists to expose.

## Where it lives

Channels are **not a standalone file** — the surface is assembled from three places:

| Piece | Location | Tier |
|---|---|---|
| Channel *declaration* (binding + credential prompt) | `<plugin>/.claude-plugin/plugin.json` → `channels[]` | read via plugin manifest |
| Org gate `channelsEnabled` | **managed / policy settings only** | Read-only policy |
| Org gate `allowedChannelPlugins` | **managed / policy settings only** | Read-only policy |
| Per-channel credentials | `~/.claude/channels/<name>/.env` and Keychain / `~/.claude/.credentials.json` | **secrets — never read/display/commit** |
| Which channels are *live* | the `--channels` argv of the running process | not persisted anywhere |

Official channel plugins are present but **not installed**:
`~/.claude/plugins/marketplaces/claude-plugins-official/external_plugins/{telegram,discord,imessage,fakechat}/`.

## Configuration

### The `channels` manifest key

A plugin declares channels as an array. The inner object is `.strict()`:

| Field | Type | Required | Semantics |
|---|---|---|---|
| `server` | string, min 1 | **yes** | Name of the MCP server this channel binds to. **Must match a key in this plugin's `mcpServers`** — a mismatch is a broken channel ccstack should flag |
| `displayName` | string | no | Human-readable name in the config dialog. Defaults to the server name |
| `userConfig` | record<string, ConfigField> | no | Fields to prompt for when enabling the plugin; saved values substitute into `${user_config.KEY}` in the `mcpServers` env |

```json
{ "channels": [
  { "server": "telegram", "displayName": "Telegram",
    "userConfig": {
      "bot_token": { "type": "string", "title": "Bot token", "sensitive": true },
      "owner_id":  { "type": "string", "title": "Owner ID" }
    } } ] }
```

So `channels[]` is **not a channel definition** — it is a *binding plus a credential prompt* for an
MCP server defined elsewhere in the same manifest.

### `userConfig` field schema (the `sensitive` flag is channel-critical)

| Field | Type | Meaning |
|---|---|---|
| `type` | enum | `string`, `number`, `boolean`, … |
| `title` / `description` | string | Label / help text in the dialog |
| `required` | boolean | Validation fails when empty |
| `default` | string \| number \| boolean \| string[] | Used when the user provides nothing |
| `multiple` | boolean | For `string`: allow an array |
| `sensitive` | boolean | **masks input and stores the value in secure storage (Keychain / credentials file), not settings.json** |
| `min` / `max` | number | Number type only |

Key names must match `/^[A-Za-z_]\w*$/` (they become `CLAUDE_PLUGIN_OPTION_<KEY>` env vars).
**`sensitive: true` values share an ~2 KB Keychain budget with OAuth tokens** — a channel plugin
with several sensitive fields can exhaust it. ccstack must **never read, display, or commit** these.

### The two org-gate keys (managed/policy tier only)

**`channelsEnabled`** — managed-org opt-in. Default is auth-dependent:

| Auth context | Managed settings present? | Default |
|---|---|---|
| claude.ai **Team / Enterprise** | either | **Blocked** until explicitly `true` |
| claude.ai **Pro / Max**, no org | — | **Allowed** (org checks skipped) |
| **Console API key** | no managed settings | **Allowed** |
| **Console API key** | managed settings exist | **Blocked** until `true` |

That last row is the trap: deploying *any* managed settings flips a Console org from allowed to
blocked unless `channelsEnabled` is set.

**`allowedChannelPlugins`** — a **tri-state** allowlist of `{marketplace, plugin}` entries. This is
the crux of "channels is a slice of Settings":

| Value | Effect |
|---|---|
| **absent / undefined** | Anthropic-maintained default allowlist applies |
| **`[]` (empty array)** | **Blocks everything.** (`[]` is truthy in JS, so it is treated as an org-set list with zero entries — every check fails, with the org-flavoured error) |
| **non-empty list** | **Replaces** the Anthropic list entirely — the union is *not* taken |

An entry matches only when **both** `plugin` and `marketplace` match — a plugin re-installed from a
different marketplace fails the allowlist even under an identical name (a realistic failure here,
given this machine already carries a marketplace-rename orphan).

## How the data is structured and exposed

### On-disk shape (real, this machine)

Both org gates read `null` in `~/.claude/settings.json`:

```json
{ "channelsEnabled": null, "allowedChannelPlugins": null }
```

But that placement is **inert** — the gate reads the *policy* tier directly (`wr("policySettings")`),
not the merged settings chain. Setting either key in user, project, or local settings does nothing;
ccstack must render them **read-only, provenance `policySettings`**, and flag a user-scope
occurrence as dead config. No managed settings and no installed channel plugin exist here, so there
is **no live configured-channel example** to show — the surface is empty and must render as
"supported but empty".

### How ccstack's type model represents it — there is no `SurfaceKind` for channels

`app/server/src/core/surface.ts` has **no `"channel"` kind**. That is correct and deliberate:
channels are assembled from surfaces that already exist in the model, so ccstack composes rather
than inventing a kind:

- the two org gates are keys within a **`"managed-settings"`** surface → `ReadOnlyPolicy` (rendered
  locked);
- the `channels[]` block is read from the **plugin manifest** (the plugins surface);
- the credentials are secrets, not a surface at all.

A proposed read model (not built — no `core/channels.ts`) is therefore a *view over* those, not a
file scan:

```ts
interface ChannelDeclarationView {
  pluginId: string;
  server: string;                     // must join a key in the plugin's mcpServers
  displayName?: string;
  serverJoinResolves: boolean;        // validation: server ∈ mcpServers of the same manifest
  declaresPermissionRelay: boolean;   // claude/channel/permission — a louder risk badge
  sensitiveConfigKeys: string[];      // never read the values
}
interface ChannelOrgGates {
  channelsEnabled: boolean | undefined;      // provenance MUST be policySettings
  allowedChannelPlugins: { marketplace: string; plugin: string }[] | undefined; // tri-state
  gatesAreReadOnly: true;
}
```

### Channels are launch-time state, not persistent config

Which channels are live is decided **entirely by the `--channels` argv of the running process**.
There is no settings key, no `~/.claude.json` field, no file recording "channel X is on". So:

1. **ccstack cannot enable a channel** — enabling means restarting the CLI with different argv.
2. **ccstack cannot reliably report which channels are active** without inspecting live process
   argv — a runtime concern, not config.
3. **What ccstack *can* do is fully static and genuinely useful**: inventory which installed plugins
   *declare* channels, validate the `server` → `mcpServers` join, surface the org gates, and
   generate the correct launch command.

Flags: `--channels plugin:<name>@<marketplace>` or `server:<name>` (space-separated, this session
only); `--dangerously-load-development-channels` bypasses the **allowlist only** (per-entry, behind
a full-screen confirmation) — **ccstack never generates that**, nor `--dangerously-skip-permissions`.

### HTTP surface

`GET /api/channels` returns the scoped composed inventory and read-only policy view. The shared
`POST /api/connections/custom/{preview,apply}` flow creates or updates a reviewed ccstack-owned
channel wrapper; it never edits policy, credentials, or a third-party installation cache.

## How ccstack handles it

- **Tier:** a composed **read-only inventory**. The org gates are `ReadOnlyPolicy` (locked); the
  plugin declaration is read-only; credentials are off-limits.
- **Effect timing:** **new session / launch flag.** `--channels` takes effect on a **new process
  only** — not live-reloadable by any mechanism. Installing a channel plugin takes the next session
  *and still requires* `--channels`. The org gates refresh with managed settings, then next session
  (Medium confidence — not tested).
- **Toggle:** **none.** Enablement is launch-flag state. Offer a copyable `claude --channels
  plugin:<name>@<marketplace>` command instead of a switch.
- **Reads:** join `channels[].server` against `mcpServers`; reconcile declared plugins against the
  effective allowlist (matching on **both** `plugin` and `marketplace`); read the org gates from
  policy settings only.
- **Writes:** only inside a reviewed ccstack-authored wrapper plugin. Never write
  `channelsEnabled` or `allowedChannelPlugins` (managed, admin-owned), never write channel
  credentials, and never mutate a third-party installation cache.

## Honest constraints

- **Enablement is not persistent configuration at all.** It is a per-session launch flag — this
  determines the entire feature. ccstack presents inventory + a launch-command generator, not a
  toggle.
- **The org gates are managed-tier-only and inert elsewhere.** A `channelsEnabled` found in a
  user-scope file is dead config — flag it.
- **Org-blocked channels are invisible as broken** (gate 4): the server connects, its tools work,
  inbound messages are *silently* dropped. This is the flagship drift catch — show an org-gate
  banner when `channelsEnabled` is not `true` in policy settings.
- **Channels are the only surface that lets external, often unauthenticated parties put text
  directly into Claude's context.** *"An ungated channel is a prompt injection vector."* The sender
  allowlist is enforced **by the plugin, not the harness** — Claude Code has no visibility into it,
  and no ccstack-readable setting reflects it. The common implementation bug is gating on the room
  (`chat.id`) instead of the sender (`from.id`).
- **The permission relay is the sharpest edge.** An optional second capability,
  `claude/channel/permission`, lets a channel approve tool use remotely — **anyone who can reply can
  approve tool calls.** ccstack should badge a plugin declaring it as a remote-approval surface,
  louder than a read-only channel. (Clients v2.1.211+ sanitize the relayed `description`/
  `input_preview`; earlier clients relay `description` raw. Both fields are untrusted regardless.)
- **`sensitive` `userConfig` values live in Keychain / `.credentials.json`** on a shared ~2 KB
  budget — never read, display, or commit; a multi-field channel plugin can exhaust it.
- **The default Anthropic allowlist contents (`Auo()`) could not be extracted** — it is a runtime
  ledger lookup, consistent with the four `external_plugins` present but not confirmed exhaustively.
- **Whether `<channel>` content is treated as untrusted beyond the tag wrapper** could not be
  confirmed — the wrapper exists; explicit untrusted-data language (as for `<routine-fire-payload>`)
  was not found.

## Build status

**Built.** `core/channels.ts` composes installed plugin declarations with their MCP bindings and
managed-policy gates. `/api/channels` keeps Global versus Project/Local installations separate,
reports inert lower-tier policy keys, validates the `server` join, reconciles the explicit
allowlist, and returns only sanitized transport fields plus credential field metadata.

The Channels screen supports search, detail inspection, plugin-level enable/disable, policy and
readiness diagnostics, a copyable next-session launch command, and reviewed authoring or editing
of a focused ccstack-owned channel wrapper. It never reads credential values or generates bypass
flags. A normal MCP server is not presented as a channel: the authoring flow explicitly requires
the server itself to implement the experimental protocol. No channel is installed on this
machine, so the live surface correctly renders the supported empty state.

## Source

`docs/formats/channels.md` (§1 the six gates, §2 `channels` manifest key + `userConfig`, §3
`channelsEnabled`/`allowedChannelPlugins` tri-state + policy-tier placement, §5 launch-time state,
§6 security + permission relay, §8 read/write guidance). `app/server/src/core/surface.ts` (**no
`channel` kind** — composed from `managed-settings` → ReadOnlyPolicy + the plugin manifest).
Real data: `~/.claude/settings.json` `channelsEnabled`/`allowedChannelPlugins` (both `null`);
`external_plugins/{telegram,discord,imessage,fakechat}` present, none installed.

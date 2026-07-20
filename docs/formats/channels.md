# Format reference — Channels

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: official docs (`channels`, `channels-reference`) cross-checked against the
> 2.1.215 Mach-O binary (`strings -a`; 115 `channel` references) and the live corpus.
> **Everything read-only.**
>
> Deepens `docs/formats/plugins.md` §2.6 and `docs/formats/settings.md` §2.4.
> Channels are a **research preview** — version-gate everything.

Doc sources:
- https://code.claude.com/docs/en/channels (user-facing, enterprise controls)
- https://code.claude.com/docs/en/channels-reference (the `claude/channel` contract)

---

## 1. What a channel is in 2.1.215

**A channel is an MCP server that pushes events *into* a running Claude Code session.**
Ordinary MCP servers are pull-only: Claude calls a tool when it decides to. A channel
inverts that — the server emits a notification and the text lands in Claude's context
between turns, unprompted.

The mechanism is a single MCP capability declaration:

```ts
capabilities: { experimental: { 'claude/channel': {} } }
```

Presence of that key is what makes an MCP server a channel; Claude Code registers a
notification listener for it. The server then emits `notifications/claude/channel` with
`content` (the body) and optional `meta` (a flat string map). It arrives as:

```text
<channel source="webhook" severity="high" run_id="1234">
build failed on main: https://ci.example.com/run/1234
</channel>
```

`source` is set automatically from the server name. Each `meta` key becomes an attribute;
**keys must be identifiers (letters, digits, underscores) — keys with hyphens are
silently dropped.**

Channels can be two-way: a standard MCP tool (conventionally `reply`) lets Claude send
back. Telegram, Discord, iMessage, and the `fakechat` demo ship in the preview.

**Events only arrive while the session is open.** A channel is not a daemon — it is an
input path into a session you already have running.

### 1.1 The three things that must all be true

This is the part worth internalizing, because a channel silently doing nothing is the
default failure mode. From the binary's gate function `tor`, in order:

```js
if (!t?.experimental?.["claude/channel"])
  return { action:"skip", kind:"capability", reason:"server did not declare claude/channel capability" }
if (En() !== "firstParty")
  return { action:"skip", kind:"provider",  reason:"channels are not available on third-party providers" }
if (!iNe())
  return { action:"skip", kind:"disabled",  reason:"channels feature is not currently available" }
let n = wr("policySettings")
if ($Dt(n))
  return { action:"skip", kind:"policy",    reason:"channels not enabled by org policy (set channelsEnabled: true in managed settings)" }
```

…followed by the `--channels` session check and the allowlist check. Six gates total:

| # | Gate | Skip `kind` | Failure mode |
|---|---|---|---|
| 1 | Server declares `claude/channel` | `capability` | Not a channel |
| 2 | First-party provider (not Bedrock / GCP / Foundry) | `provider` | Unavailable |
| 3 | Feature rollout flag | `disabled` | Unavailable |
| 4 | Org policy `channelsEnabled` | `policy` | **Server connects, tools work, messages silently dropped** |
| 5 | Named in `--channels` this session | `session` | Not registered |
| 6 | On the effective allowlist | `allowlist` / `marketplace` | Not registered |

> **Gate 4 is the cruel one**, and the docs confirm it: *"the MCP server still connects
> and its tools work, but channel messages won't arrive."* Everything looks healthy. This
> is precisely the class of invisible drift ccstack exists to expose.

**`--channels` is mandatory and per-session.** Being in `.mcp.json` is never enough. So
**channel enablement is not persistent configuration at all** — it is a launch flag. See
§5, which is the most important section for ccstack.

## 2. Plugin-provided channels — the `channels` manifest key

A plugin declares channels in `.claude-plugin/plugin.json`. Schema (`nKm`), verbatim from
the binary — note the inner object is `.strict()`:

| Field | Type | Required | Meaning |
|---|---|---|---|
| `server` | string, min 1 | **yes** | *"Name of the MCP server this channel binds to. Must match a key in this plugin's `mcpServers`."* |
| `displayName` | string | no | *"Human-readable name shown in the config dialog title (e.g., "Telegram"). Defaults to the server name."* |
| `userConfig` | record<string, ConfigField> | no | *"Fields to prompt the user for when enabling this plugin in assistant mode. Saved values are substituted into `${user_config.KEY}` references in the `mcpServers` env."* |

```json
{
  "channels": [
    { "server": "telegram",
      "displayName": "Telegram",
      "userConfig": {
        "bot_token": { "type": "string", "title": "Bot token", "sensitive": true },
        "owner_id":  { "type": "string", "title": "Owner ID" }
      } }
  ]
}
```

The `channels` array is therefore **not** a channel definition — it is a *binding plus a
credential prompt* for an MCP server defined elsewhere in the same manifest. A channel
entry whose `server` does not match an `mcpServers` key is broken; ccstack should
validate that join.

### 2.1 `userConfig` field schema (`jRl`)

Shared with plugin-level `userConfig` (`plugins.md` §2.5), reproduced here because the
`sensitive` flag is a channel-critical detail — bot tokens are the normal case.

| Field | Type | Meaning |
|---|---|---|
| `type` | enum | Field type (`string`, `number`, `boolean`, …) |
| `title` | string | Label in the config dialog |
| `description` | string | Help text |
| `required` | boolean | *"validation fails when this field is empty"* |
| `default` | string \| number \| boolean \| string[] | Used when the user provides nothing |
| `multiple` | boolean | For `string`: allow an array |
| `sensitive` | boolean | *"masks dialog input and stores value in secure storage (keychain/credentials file) instead of settings.json"* |
| `min` / `max` | number | Number type only |

Key names must match `/^[A-Za-z_]\w*$/` because *"they become `CLAUDE_PLUGIN_OPTION_<KEY>`
env vars in hooks."*

> **`sensitive: true` values go to the macOS Keychain (or `~/.claude/.credentials.json`),
> sharing an ~2 KB total budget with OAuth tokens** (`plugins.md` §2.5). ccstack must
> never read, display, or copy these values — and must never include them in a truth-repo
> commit. A channel plugin with several sensitive fields is also a real risk of exhausting
> that budget; the manifest schema itself warns *"Keep sensitive value counts small."*

Live example on this machine: the official marketplace ships channel plugins at
`~/.claude/plugins/marketplaces/claude-plugins-official/external_plugins/{telegram,discord,imessage,fakechat}/`.
**None is installed and none is enabled here** — no `~/.claude/channels/` directory
exists, so no live configured-channel example is available. The per-channel credential
path the docs specify is `~/.claude/channels/<name>/.env`.

## 3. `channelsEnabled` and `allowedChannelPlugins`

Both are **managed-settings-only**, and the binary proves it: the gate reads
`wr("policySettings")` — the policy tier — not the merged settings chain.

### 3.1 `channelsEnabled`

```
Managed-org opt-in for channel notifications (MCP servers with the claude/channel
capability pushing inbound messages). claude.ai Teams/Enterprise: default off.
Console: default on unless managed settings exist. Set true to allow; users then
select servers via --channels.
```

The default is **auth-dependent**, from `$Dt`:

```js
function $Dt(e){
  if (Wo()) { let t = oa(); return (t === "team" || t === "enterprise") && e?.channelsEnabled !== !0 }
  return e !== null && e.channelsEnabled !== !0
}
```

| Auth context | Managed settings present? | Default |
|---|---|---|
| claude.ai **Team / Enterprise** | either | **Blocked** until explicitly `true` |
| claude.ai **Pro / Max**, no org | — | **Allowed** — org checks skipped entirely |
| **Console API key** | no managed settings (`null`) | **Allowed** |
| **Console API key** | managed settings exist | **Blocked** until explicitly `true` |

That last row is the trap: deploying *any* managed settings file flips a Console org from
allowed to blocked unless `channelsEnabled` is set. The `e !== null` test is doing that
work. Confidence: **High** (function read directly).

### 3.2 `allowedChannelPlugins` — the tri-state

```js
function b7r(e) {
  if (e) return { entries: e, source: "org" }
  return { entries: Auo(), source: "ledger" }
}
```

Schema: `S.array(S.object({ marketplace: S.string(), plugin: S.string() })).optional()`,
described as *"Managed-org allowlist of channel plugins. When set, replaces the default
Anthropic allowlist — admins decide which plugins may push inbound messages. Undefined
falls back to the default. Requires `channelsEnabled: true`."*

This confirms `settings.md` §2.4's REPLACE semantics, and pins the tri-state exactly —
note that `b7r` branches on **truthiness**, not `undefined`:

| Value | `source` | Effect |
|---|---|---|
| **absent / undefined** | `ledger` | Anthropic-maintained default allowlist applies |
| **`[]` (empty array)** | `ledger` — see below | Intent: block all. **But `[]` is truthy in JS**, so `b7r` returns `{entries: [], source: "org"}`. `.some()` over an empty array is always false → everything blocked, `source: "org"` |
| **non-empty list** | `org` | **Replaces** the Anthropic list entirely — union is *not* taken |

So `[]` does block everything, and does so with the org-flavoured error message. The
docs' own caveat still holds: *"If you set an empty array, you block all channel plugins
from the allowlist, but `--dangerously-load-development-channels` can still bypass that
block. To block channels entirely including the development flag, leave `channelsEnabled`
unset instead."*

The two distinct rejections, verbatim from the binary:

```
plugin <p>@<m> is not on your org's approved channels list (set allowedChannelPlugins in managed settings)
<x> is not on the approved channels allowlist (use --dangerously-load-development-channels for local dev)
```

There is also a **marketplace-identity** check that fires before the allowlist:

```
you asked for plugin:<name>@<marketplace> but the installed <name> plugin is from <other|an unknown source>
```

An entry matches only when **both** `plugin` and `marketplace` match — a plugin
re-installed from a different marketplace fails the allowlist even though the name is
identical. Given this machine already carries an orphan `enabledPlugins` key from a
marketplace rename (`README.md` §1.5), that is a realistic failure here.

### 3.3 Settings-file placement

| Key | Valid scope | ccstack may write? |
|---|---|---|
| `channelsEnabled` | **managed / policy settings only** | **No** |
| `allowedChannelPlugins` | **managed / policy settings only** | **No** |

Setting either in user, project, or local settings is **inert** — the gate reads
`policySettings` directly. ccstack must render them as **read-only, provenance
`policySettings`**, and if it ever finds one in a user-scope file, flag it as dead config.
Confidence: **High**.

## 4. `--channels` and the development flag

| Flag | Form | Notes |
|---|---|---|
| `--channels` | `plugin:<name>@<marketplace>` or `server:<name>` | Space-separated; opts servers in **for this session only** |
| `--dangerously-load-development-channels` | same entry forms | Bypasses the **allowlist only**, per-entry, after a full-screen confirmation dialog |

The entry parser (`Nat`) splits on `:` and matches `server` entries by exact name,
`plugin` entries by the plugin name — so `--channels` accepts bare `.mcp.json` servers as
well as plugins.

The development flag's limits, worth stating because they are easy to assume away:

- It bypasses **the allowlist only**. `channelsEnabled` still applies (`if (!o.dev)`
  guards only the allowlist branch).
- The bypass is **per-entry**. Combining it with `--channels` does not extend the bypass
  to those entries.
- It triggers a **blocking full-screen warning** requiring explicit confirmation.

The startup notice, verbatim: `Channels (experimental) messages from <entry> inject
directly in this session · restart without --dangerously-load-development-channels to
stop`. Under org block, the user sees: `Inbound messages will be silently dropped` /
`Have an administrator set channelsEnabled: true in managed settings`.

## 5. Channels are launch-time state, not persistent config

**This is the section that determines ccstack's channel feature.**

Which channels are live is decided **entirely by the `--channels` argv of the running
process**. There is no settings key, no `~/.claude.json` field, and no file that records
"channel X is on". Verified: no channel-enablement key exists in the settings schema or
the `~/.claude.json` key list; the only two keys are the managed-org gates in §3.

Consequences:

1. **ccstack cannot enable a channel.** Enabling means restarting the CLI with different
   argv. Editing config achieves nothing.
2. **ccstack cannot reliably report which channels are active** without inspecting live
   process argv — a runtime concern, not a config one.
3. **What ccstack *can* do is fully static and genuinely useful**: inventory which
   installed plugins *declare* channels, validate the `server` → `mcpServers` join,
   surface the org gates, and generate the correct launch command.

Confidence: **High**. This mirrors `plugins.md`'s session-sideload case — a delivery path
with no persistent record.

## 6. Security and trust

Channels are the only surface that lets **external, often unauthenticated parties put
text directly into Claude's context**. The published guidance is unusually blunt: *"An
ungated channel is a prompt injection vector."*

| Control | What it does | Where enforced |
|---|---|---|
| Sender allowlist | Only approved sender IDs push; everyone else silently dropped | **In the channel server**, not Claude Code |
| Pairing | Telegram/Discord: DM the bot → code → approve in session | Channel plugin |
| `--channels` opt-in | Per-session, explicit | Claude Code |
| `channelsEnabled` | Org master switch | Managed settings |
| `allowedChannelPlugins` | Which plugins may register | Managed settings |
| Marketplace identity | `plugin`+`marketplace` must both match | Claude Code |

**The sender allowlist is enforced by the plugin, not the harness.** Claude Code has no
visibility into it. A third-party channel plugin with a weak or absent gate is a direct
injection path, and no ccstack-readable setting reflects that.

The docs are specific about the most common implementation bug: gate on the **sender**
(`message.from.id`), not the room (`message.chat.id`) — in a group chat, gating on the
room lets anyone in an allowlisted group inject into the session.

### 6.1 Permission relay — the sharpest edge

An optional second capability, `claude/channel/permission`, lets a channel receive tool-
approval prompts and return verdicts remotely. **Anyone who can reply through the channel
can approve tool use in the session.** The docs: *"Only declare the capability if your
channel authenticates the sender."*

Mechanics worth recording: `request_id` is five lowercase letters from `a`–`z` **excluding
`l`** (so it never reads as `1`/`I` on a phone); Claude Code accepts only IDs it issued;
the local dialog stays open and **first answer wins**; verdicts do not affect future
calls. Project-trust and MCP-consent dialogs **do not** relay.

Clients on **v2.1.211+** sanitize `description` and `input_preview` before relaying —
neutralizing direction-override and invisible characters, folding whitespace, relaying up
to 3,500 code points with a counted `⋯ N code points elided ⋯` marker. **Earlier clients
relay `description` raw.** Both fields are untrusted regardless.

> **ccstack should badge a plugin declaring `claude/channel/permission` as a remote-
> approval surface** — it is materially more dangerous than a read-only channel, and
> nothing in the plugin listing distinguishes them.

For unattended use the docs suggest `--dangerously-skip-permissions`; ccstack should
never generate that. Note explicit `ask` rules, org-`ask` connector tools, and
`requiresUserInteraction` MCP tools still prompt regardless.

## 7. Doc vs reality

| # | Claim | Source | Reality on 2.1.215 | Impact |
|---|---|---|---|---|
| 1 | `allowedChannelPlugins` replaces the default when set | docs + `settings.md` §2.4 | **Confirmed** in `b7r`. Also: `[]` is truthy, so empty-array → `source:"org"` and blocks everything | Low — behaviour matches intent |
| 2 | Console orgs get channels by default | docs (partially) | Only when **no managed settings exist**. `e !== null` — deploying any managed settings flips the default to blocked | **Medium** — surprising and undocumented in this precision |
| 3 | Channel state is configuration | reasonable assumption | **False.** Purely `--channels` argv; no persistent key anywhere | **High** — determines the whole feature |
| 4 | Org-blocked channels are visible as broken | — | **No.** Server connects, tools work, messages *silently* dropped | **High** — flagship drift detection |
| 5 | Allowlist matches on plugin name | reasonable assumption | Matches on **`plugin` + `marketplace`**; a marketplace rename breaks it with a distinct error | Medium — this machine already has a rename orphan |
| 6 | Both keys are ordinary settings | — | **managed/policy tier only**; inert elsewhere (`wr("policySettings")`) | Medium |

No contradiction found between the published docs and the binary. The gaps are precision,
not correctness — unusually good for a research-preview feature.

## 8. ccstack READ / WRITE guidance

### READ

| Source | Path | Notes |
|---|---|---|
| Plugin channel declarations | `<plugin>/.claude-plugin/plugin.json` → `channels[]` | Join `server` against the same manifest's `mcpServers` |
| Official channel plugins | `~/.claude/plugins/marketplaces/claude-plugins-official/external_plugins/{telegram,discord,imessage,fakechat}/` | Present but not installed here |
| Managed gates | policy/managed settings → `channelsEnabled`, `allowedChannelPlugins` | **Read-only**, provenance `policySettings` |
| Per-channel credentials | `~/.claude/channels/<name>/.env` | **Do not read.** Absent on this machine |
| Sensitive `userConfig` | Keychain / `~/.claude/.credentials.json` | **Never read, display, or commit** |

### WRITE

| Action | Verdict |
|---|---|
| Enable/disable a channel | **Not possible.** Launch-flag state (§5). Offer a copyable `claude --channels …` command instead |
| Set `channelsEnabled` | **Never** — managed settings, admin-owned |
| Set `allowedChannelPlugins` | **Never** — same |
| Write channel credentials | **Never** — Keychain / `.env`, both secrets |
| Author a `channels` block | Only in a **ccstack-authored plugin** |

### Presentation

Present channels as a **read-only capability inventory with a launch-command generator**.
Concretely:

1. **"Declares channels" badge** on any plugin with a `channels` key, with a distinct,
   louder badge for `claude/channel/permission` (§6.1).
2. **Org-gate banner** when `channelsEnabled` is not `true` in policy settings:
   *"Channels are blocked by org policy — servers will connect and their tools will work,
   but inbound messages are silently dropped."* This is the flagship drift catch.
3. **Broken-join validation** — `channels[].server` with no matching `mcpServers` key.
4. **Allowlist reconciliation** — declared channel plugins vs the effective allowlist,
   matching on **both** `plugin` and `marketplace`. Report a marketplace mismatch
   distinctly; this machine has a live rename orphan that would trip it.
5. **Launch-command generator** producing
   `claude --channels plugin:<name>@<marketplace>`. **Never** emit
   `--dangerously-load-development-channels` or `--dangerously-skip-permissions`.
6. **Research-preview badge.** The docs state *"the `--channels` flag syntax and protocol
   contract may change."* Version-gate to 2.1.x and re-verify on upgrade.

### Effect timing

| Change | Takes effect |
|---|---|
| `--channels` | **New process only.** Not live-reloadable by any mechanism |
| `channelsEnabled` / `allowedChannelPlugins` | Managed-settings refresh, then **next session**. Confidence: **Medium** — not tested; general settings live-reload, but these are read at channel-registration time, which happens at startup |
| Installing a channel plugin | Next session, **and** still requires `--channels` |
| Editing plugin `channels[]` | Next session (`/reload-plugins` for the MCP server; channel registration is startup-bound) |

## 9. What I could not verify

- **Live channel behaviour.** No channel is installed or enabled on this machine, and
  installing one would have mutated the live config. All runtime claims come from the
  binary and the docs.
- **Whether `channelsEnabled` re-reads mid-session** on a managed-settings change. Marked
  Medium above.
- **`Auo()`, the default Anthropic allowlist contents.** It is a runtime ledger lookup,
  not a static string table I could extract. The docs say it is the channel plugins in
  `claude-plugins-official` — consistent with the four `external_plugins` present here,
  but I could not confirm the exact set from the binary.
- **Whether `<channel>` content is treated as untrusted by the model's system prompt**
  beyond the tag wrapper itself. The wrapper is confirmed; explicit
  untrusted-data language (as exists for `<routine-fire-payload>`) I did **not** find for
  channels.

# Permissions

> Rules that grant, deny, or gate every tool call — the surface where a wrong toggle grants
> capability the owner never intended · **Editable config** · **live** (re-read proven, re-derivation
> not)

## What it is

Permissions are `allow` / `deny` / `ask` rule arrays plus a `defaultMode`, all under a
`permissions` key in each settings file. Every tool call is evaluated against the merged rule set to
decide: run silently, prompt the user, or block. This is **the highest-stakes surface in ccstack** —
a wrong rule here is not a cosmetic bug, it grants an agent a capability the owner did not mean to
grant. Three facts define it: rules **merge across scopes (never override)**, so a project cannot
narrow a user grant; **`deny` from any scope beats `allow` from every scope**, tier-blind; and a
byte-perfect file can be **silently inert** (untrusted workspace, auto-mode drop, protected paths).
ccstack must render *effective* state, never *declared* state.

## Where it lives

`permissions` sits in the same four settings files as everything else — `~/.claude/settings.json`
(user), `<cwd>/.claude/settings.json` (project), `<repo-root>/.claude/settings.local.json` (local,
gitignored), and managed policy settings. There is no separate permissions file. Trust state — which
gates whether project `allow` rules apply at all — lives elsewhere, in
`<config>/.claude.json` → `projects["<abs path>"].hasTrustDialogAccepted` (**read-only to ccstack**,
D3).

## Configuration

### Which tools accept a specifier

| Tool | Specifier form | Matching |
|---|---|---|
| `Bash` | `Bash(cmd *)`, `Bash(cmd:*)`, exact | prefix/wildcard over the command string; compound commands match **per subcommand** |
| `PowerShell` | as Bash | alias-canonicalized, case-insensitive; AST split on `\|`,`;`,`&&`,`\|\|` |
| `Read` | `Read(path)` | gitignore-style, 4 anchors (`//`, `~/`, `/`, bare) |
| `Edit` | `Edit(path)` | same; covers **all** file-editing tools |
| `WebFetch` | `WebFetch(domain:host)` | case-insensitive host, `*.` prefix only |
| `Agent` | `Agent(name)` | exact agent name; `deny` is the per-subagent disable |
| `Skill` | `Skill(name)` | exact skill name |
| `Cd` | `Cd(path)` | whole-path; any allow rule switches `/cd` to allowlist mode |
| `mcp__*` | `mcp__server`, `mcp__server__tool` | server-level or tool-level |
| any tool | `Tool(param:value)` | **deny/ask only** |
| `*`, `mcp__*` | tool-name glob | **deny/ask only** |

**Accepted but never matched** (2.1.210+, emits a startup warning): `Write(path)`,
`NotebookEdit(path)`, `Glob(path)`. A user who writes `Write(docs/**)` believing it restricts writes
has an inert rule — ccstack must lint for these and offer the rewrite.

**The built-in read-only Bash set is not configurable and always runs** — `ls cat echo pwd head tail
grep find wc which diff stat du cd` and read-only `git` forms run with no prompt **in every mode**,
including `dontAsk` and `plan`. They are in no settings file. ccstack's effective view must show them
as an implicit always-allow band or it lies about what an agent can do. To force a prompt on one, add
an `ask`/`deny` rule.

### Rule buckets and `defaultMode`

- **`allow`** — runs without prompting (except in auto mode, which drops broad rules; §"resolution").
- **`deny`** — blocks; nothing overrides, from any scope.
- **`ask`** — prompts even when a more specific `allow` also matches; in `dontAsk`, **denied**.
- **`defaultMode`** — the mode for calls no rule resolves. Values: `default` (alias `manual`,
  2.1.200+), `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`.
- **`additionalDirectories`** — extra roots Claude may read/edit; concat+dedupe merge; **trust-gated
  at project scope.**
- Self-restriction scalars, legal on **any** scope, value only `"disable"`:
  `disableBypassPermissionsMode`, `disableAutoMode`.

### The `defaultMode` values, fully

| Mode | Behavior | Protected-path writes |
|---|---|---|
| `default`/`manual` | prompt on anything unresolved | **prompted** |
| `acceptEdits` | auto-accept file edits | prompted |
| `plan` | read-only planning; no writes/exec | prompted |
| `auto` | classifier auto-approves; **drops broad allow rules** | routed to classifier |
| `dontAsk` | never prompt — unresolved calls **denied** | **denied** |
| `bypassPermissions` | skip all checks | **allowed** (2.1.126+) |

**`auto` is the owner's live mode** (`~/.claude/settings.json` → `permissions.defaultMode: "auto"`).
It cannot be set from project/local scope (silently ignored, 2.1.142+ — "a repo cannot grant itself
auto mode"); it must live at user scope. It is also gated by account/model/provider eligibility and,
on Team/Enterprise, an admin toggle — so ccstack must present it as *"requested; availability depends
on account and model"*, never as *"active"*.

## How the data is structured and exposed

### On-disk — the owner's live corpus (harvested read-only)

`/Users/maverick/.claude/settings.json`:

```json
"permissions": { "allow": [], "defaultMode": "auto" }
```

Zero user-scope rules — **the safest possible user posture**; the risk here is carried by `"auto"`,
not by rules. Across 13 project files, only 5 carry a `permissions` key; **43 rules total, all in
`allow`, ~91% Bash, zero `deny`, zero `ask`, zero `additionalDirectories`.** Real rules contain
escaped metacharacters that are semantically load-bearing:

```
Bash(echo "mockup8: $\(curl … \)")
Bash(curl -s -o /dev/null -w "%{http_code}\\n" http://localhost:4599/mockup7.html)
```

These came from "Yes, don't ask again" (2.1.202+ escapes gitignore metacharacters). ccstack **must
round-trip them byte-faithfully and must not "helpfully" unescape them.** Two live rules the linter
should flag but never auto-remove: `Bash(rm:*)` and `Bash(curl:*)` in `claude-code-analysis`.

### How ccstack's type model represents it — `app/server/src/core/effective-config.ts`

`permissions.allow`, `.deny`, `.ask`, and `.additionalDirectories` are all in
`ARRAY_CONCAT_DEDUPE_KEYS`, so `classifyKey` routes them to `"array-concat-dedupe"`:
`computeEffectiveKey` flattens every defining tier's array and dedupes, with **no winning source**
(`winningSource: undefined`) — a union, attributed to all contributors. `defaultMode` is a scalar
(highest tier wins).

The R4-critical piece is that permissions cannot be presented mode-blind. The engine is
**mode-parameterized**:

```ts
export interface EffectivePermissionsView { allow: string[]; droppedByMode: string[]; }

export function computeEffectivePermissionsAllow(
  sources: SourcedSettings[],
  mode: PermissionMode,           // "default"|"acceptEdits"|"plan"|"auto"|"dontAsk"|"bypassPermissions"
): EffectivePermissionsView {
  const merged = computeEffectiveKey(sources, "permissions.allow").value as string[] | undefined;
  const allowRules = merged ?? [];
  if (mode !== "auto") return { allow: allowRules, droppedByMode: [] };
  // auto mode: partition into kept vs dropped
  const kept: string[] = []; const dropped: string[] = [];
  for (const rule of allowRules) (isWildcardedAllowRule(rule) ? dropped : kept).push(rule);
  return { allow: kept, droppedByMode: dropped };
}
```

`isWildcardedAllowRule` matches, verbatim from the module, blanket `Bash(*)`/`PowerShell(*)`,
wildcarded interpreters (`Bash(python:*)`, `Bash(node:*)`), package-manager `run` commands, and
**all** `Agent` rules — the exact classes auto mode drops. `EffectiveValue<T>` also carries an
optional `droppedByMode?: { rule; source }[]` so a dropped rule keeps its provenance.

Provenance uses `ProvenanceSource` — `policySettings | flagSettings | localSettings |
projectSettings | userSettings` — Claude Code's own vocabulary (verified in the binary:
`userSettings` 201 refs, `policySettings` 150, `localSettings` 147, `projectSettings` 111,
`flagSettings` 77).

### HTTP surface — `app/server/src/index.ts`

`GET /api/permissions` exposes the effective rule bands, source provenance, active/inert state,
workspace trust, and configured mode. Mutation preview/apply routes manage user/project/local
rules and modes without writing trust-owned runtime state.

### The resolution pipeline — first match wins

| # | Stage | Outcome |
|---|---|---|
| 0 | **protected-path check** (writes only) | runs **before** allow rules; per mode |
| 1 | **`deny`** (merged, all scopes) | blocked; nothing overrides |
| 2 | **`ask`** (merged) | prompts even if a narrower `allow` matches; denied in `dontAsk` |
| 3 | org `ask` / MCP `requiresUserInteraction` | prompts in every mode; denied in `dontAsk` |
| 4 | **`allow`** (merged) | runs — except broad rules dropped by auto mode |
| 5 | built-in read-only Bash set | runs, no prompt, every mode |
| 6 | mode default | per the mode table |

**Specificity does not change order — a broad `deny` beats a narrow `allow`.** This is the trap:
the clean 5-tier precedence chain (managed > CLI > local > project > user) governs **scalar** keys
only. For rules, deny/ask/allow ordering is evaluated over the merged set and is **tier-blind** — a
user-scope `deny` beats a managed-scope `allow`. Any UI that renders permissions inside a generic
"precedence" component misleads; **permissions need their own view.**

## How ccstack handles it

- **Tier:** Editable config (`SURFACE_TIER.settings = "EditableConfig"`; permissions live inside
  `settings.json`).
- **Effect timing:** **live** — settings are watched, `ConfigChange` fires on mid-session edits, so
  rule edits apply without a new session. But re-*read* is proven, not re-*derivation* by every
  consumer. Honest copy: **"applies live"** — never "takes effect immediately for all surfaces."
- **Toggle:** editing an array (`allow`/`deny`/`ask`) or the scalar `defaultMode` in one scope,
  through the dry-run → apply engine.
- **Reads:** resolve the config root from `CLAUDE_CONFIG_DIR ?? ~/.claude` (never hardcode), resolve
  `settings.local.json` at the git repo root (de-worktreed), read `hasTrustDialogAccepted`
  read-only, preserve byte-level rule text (never round-trip through a typed struct — escapes are
  load-bearing). Compute the effective set as a function of **(scopes, cwd, mode, trust)** — not of
  files alone.
- **Writes:** never silent — diff first, explicit confirm. Never broaden without naming the blast
  radius. Never weaken a `deny`/`ask` as a side effect of any other operation.

## Honest constraints

- **A project CANNOT narrow a user-scope `allow`.** Arrays concat; there is no subtractive
  operation, no `remove`, no negation. The **only** cross-scope narrowing primitive is a `deny`
  rule — and deny is coarse (a bare-tool deny removes the tool from context entirely). A user-scope
  `allow` applies to **every project on the machine, forever**, until edited in user settings.
- **Auto mode silently drops the owner's own rules.** `Bash(python:*)` (×2) and `Bash(node:*)` are
  wildcarded interpreters — **inert right now** under `defaultMode: "auto"`. This is plan.md's R4
  and decisions.md D7: the effective view **must be mode-parameterized**, and a view that shows
  those rules as "active" is wrong. Auto mode also runs a classifier (Sonnet 5, costs tokens),
  pauses after 3 consecutive / 20 total blocks, and treats spoken boundaries as block signals that
  are **lost to context compaction** — the reason to convert a boundary into a `deny`.
- **Protected paths ignore allow rules entirely.** `.git`, `.claude` (except `.claude/worktrees`),
  `.vscode`, shell rc files, `.mcp.json`, `.claude.json`, and many more are checked **before** allow
  rules. `Edit(.claude/**)` does not change that — the rule is inert, and ccstack must **never**
  suggest it "to make editing easier" (it teaches a false model). ccstack writes these files via its
  own I/O, not through Claude Code, so the protection does not gate ccstack itself.
- **Workspace trust silently gates project `allow` + `additionalDirectories`** (never `deny`/`ask`).
  A byte-perfect file is inert until the trust dialog is accepted. Trust keys on the git repo root;
  **trusting a parent does not propagate to a nested project** (`~/code/projects` trust does not
  reach `~/code/projects/orpheus`). The scope selector must show trust state per project with an
  explicit "untrusted — allow rules inert" badge. **ccstack reads `hasTrustDialogAccepted`; it must
  never write it** — granting trust is granting every allow rule in the repo at once.
- **Managed-only lock keys perform the only cross-scope subtraction that exists** by *discarding*
  lower-scope contributions, not out-ranking them: `allowManagedPermissionRulesOnly`,
  `allowManagedHooksOnly`, `allowManagedMcpServersOnly`, `strictPluginOnlyCustomization`,
  `disableSideloadFlags`, and others. Available to admins exclusively; inert in user/project scope.
- **The `rm -rf` circuit breaker** prompts in every mode (including bypass/auto) for removals
  targeting `/` or `$HOME`, extended (2.1.208+) to command/process substitution.
- **No CLI oracle for merged permission rules.** `claude doctor` reports install health; `--debug`
  emits nothing about settings resolution. **Golden-fixture tests are mandatory**, and the harness
  must assert the fixture, not just the outcome.
- **Owner-specific posture worth surfacing:** `defaultMode: "auto"` **and**
  `skipDangerousModePermissionPrompt: true` are both set in `~/.claude/settings.json` (the second
  suppresses the one-time bypass-permissions responsibility dialog). ccstack should surface this
  pairing in a security summary — not to change it, but because it is invisible from the CLI.

## Build status

**Built for rules, mode, trust, and scoped writes.** `/api/permissions` and the Permissions screen
show Deny, Ask, and Allow as separate bands with provenance, active/inert state, workspace trust,
the effective default mode, and rule-specific warnings. User, project, and local rules can be
added, edited, or removed through a reviewed minimal JSON change; mode changes use the same
preview/apply contract. Trust remains read-only and Auto mode is refused outside Global scope.

Still pending: the implicit read-only Bash band, managed-only lock visualization, and a full
per-tool resolution simulator.

## Source

`docs/formats/permissions.md` (§2 cross-scope merge, §3 the resolution pipeline + auto-mode drop,
§4 managed-only lock keys, §5 workspace trust, §6 the live corpus, §8 the effective-set function,
§9 the "must refuse" hard spec). `docs/formats/settings.md` §4 (rule grammar). Decisions R4
(mode-parameterized view, `plan.md`), D3 (never write `~/.claude.json`), D7 (silently-inert rules →
Audit). Type model: `app/server/src/core/effective-config.ts`
(`computeEffectivePermissionsAllow`, `isWildcardedAllowRule`, `ARRAY_CONCAT_DEDUPE_KEYS`).

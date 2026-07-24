# `permissions` — Format Reference

> **Claude Code `2.1.215`** · researched 2026-07-20 · official docs cross-checked against the
> live corpus on this machine and against the 2.1.215 Mach-O binary (`strings -a`).
> Everything read-only; nothing in the live setup was modified.
>
> **This is the highest-stakes surface in ccstack.** A wrong toggle here does not produce a
> cosmetic bug — it grants an agent capability the owner did not intend. Every claim below is
> graded, and the §9 "must refuse" list is a hard specification, not advice.

**Relationship to `settings.md`.** `settings.md` §4 already documents the `permissions` object
shape, the rule grammar per tool, `defaultMode` values, and `additionalDirectories`. **This
document does not repeat that.** It covers what §4 does not: cross-scope merge and its security
consequences (§2), the full evaluation pipeline including mode and sandbox interaction (§3),
managed-only lock keys (§4), workspace trust gating (§5), the harvested live corpus (§6), and
the ccstack UI contract (§8–§9). Where §4 is the *grammar* reference, this is the *semantics and
safety* reference. Read both.

---

## 0. The three-sentence summary

1. **Permission rules merge across scopes by concat + dedupe — they never override.** A project
   file cannot narrow, remove, or shadow a user-scope `allow` entry. The only cross-scope
   narrowing primitive is `deny`.
2. **`deny` from *any* scope beats `allow` from *every* scope.** Precedence order (managed >
   CLI > local > project > user) governs *scalar* keys; it does **not** govern rule conflicts.
   Deny wins globally, regardless of which tier declared it.
3. **A correct permissions file can be silently inert.** Workspace trust gates project `allow`
   and `additionalDirectories`; auto mode drops broad allow rules on entry; protected paths
   ignore allow rules entirely. ccstack must render *effective* state, never declared state.

---

## 1. Which tools accept a specifier

`settings.md` §4.3 carries the schema regex. The operative table — what actually does something
at runtime — is below. **Confidence: High** (documented + schema, cross-checked).

| Tool | Specifier form | Matching semantics |
|---|---|---|
| `Bash` | `Bash(cmd *)`, `Bash(cmd:*)`, exact string | Prefix/wildcard over the command string; compound commands must match **per subcommand** |
| `PowerShell` | same as Bash | Alias-canonicalized, case-insensitive; AST split on `\|`, `;`, `&&`, `\|\|` |
| `Read` | `Read(path)` | gitignore-style, 4 anchors (`//`, `~/`, `/`, bare) |
| `Edit` | `Edit(path)` | same; covers **all** file-editing tools |
| `WebFetch` | `WebFetch(domain:host)` | case-insensitive host match, `*.` prefix only |
| `Agent` | `Agent(name)` | exact agent name; deny is the documented per-subagent disable |
| `Skill` | `Skill(name)` | exact skill name |
| `Cd` | `Cd(path)` | whole-path, **not** gitignore; any allow rule switches `/cd` to allowlist mode |
| `mcp__*` | `mcp__server`, `mcp__server__tool` | server-level or tool-level |
| any tool | `Tool(param:value)` | **deny/ask only**; top-level scalar input fields |
| `*`, `mcp__*` | tool-name glob | **deny/ask only** |

**Accepted but never matched** (2.1.210+, emits a startup warning): `Write(path)`,
`NotebookEdit(path)`, `Glob(path)`. Bare `Write` deny is fine. **ccstack must lint for these and
offer the rewrite** — a user who writes `Write(docs/**)` believing it restricts writes has a
rule that does nothing.

### 1.1 The built-in read-only set is not configurable

`ls`, `cat`, `echo`, `pwd`, `head`, `tail`, `grep`, `find`, `wc`, `which`, `diff`, `stat`, `du`,
`cd`, and read-only `git` forms run **with no prompt in every mode**, including `dontAsk` and
`plan`. They are not in any settings file. **ccstack's effective-permission view must show them
as an implicit always-allow band**, or the view lies about what an agent can do.

To force a prompt on one, add an `ask` or `deny` rule for it — that is the only lever.

Unquoted globs are permitted for commands whose every flag is read-only (`ls *.ts`,
`wc -l src/*.py`). Commands with write- or exec-capable flags (`find`, `sort`, `sed`, `git`)
still prompt when an unquoted glob is present, because the glob could expand to `-delete`.

---

## 2. Cross-scope merge — and the security consequence

### 2.1 The rule

| Key | Merge behavior | Confidence |
|---|---|---|
| `permissions.allow` | **concat + dedupe** across all scopes | **High** — documented |
| `permissions.deny` | **concat + dedupe** across all scopes | **High** — documented |
| `permissions.ask` | **concat + dedupe** across all scopes | **High** — documented |
| `permissions.additionalDirectories` | **concat + dedupe** | **High** — empirically verified, `merge-semantics-tests.md` §4 |
| `permissions.defaultMode` | scalar override (highest tier wins) | **High** |
| `permissions.disableBypassPermissionsMode` | scalar; any scope may set it | **High** |
| `permissions.disableAutoMode` | scalar; any scope may set it | **High** |

> Docs, permissions page: *"Permission rules behave differently because they merge across scopes
> rather than override."*

### 2.2 The consequence — a project CANNOT narrow a user-scope allow

This is the single most important security fact in this document.

Because the arrays concat, **there is no subtractive operation.** If
`~/.claude/settings.json` contains `allow: ["Bash(curl *)"]`, then:

- A project `.claude/settings.json` with `allow: []` does **not** remove it.
- A project file omitting the rule does **not** remove it.
- A project `defaultMode: "default"` does **not** remove it.
- There is **no** `permissions.remove`, no negation syntax, no scope-shadowing.

The **only** way a lower-trust scope can restrict a higher-trust scope's grant is to add a
`deny` rule — and deny is coarse: `settings.md` §4.2 documents that a broad deny cannot carry
allowlist exceptions, and a bare-tool deny removes the tool from context entirely.

**Direction of the asymmetry, stated precisely:**

| Declared in | Effect on other scopes |
|---|---|
| `allow` in **user** settings | Applies in **every project**, forever, until edited in user settings |
| `allow` in **project** settings | Applies in that project only — *and only after workspace trust* (§5) |
| `deny` in **any** scope | Blocks in that scope's reach, and **cannot be overridden by any other scope**, including managed-tier allow |

> Docs, permissions page: *"If a tool is denied at any level, no other level can allow it… a
> user-level deny blocks a project-level allow, because deny rules from any scope are evaluated
> before allow rules."*

**Note the nuance this creates against naive precedence reasoning.** Managed settings outrank
everything for *scalar* keys. But a **user-scope `deny` still blocks a managed-scope `allow`**,
because deny/ask/allow ordering is evaluated over the merged rule set and is not tier-aware. An
admin cannot force-enable a tool a user has denied. (Admins narrow via
`allowManagedPermissionRulesOnly`, §4 — which discards the user's rules rather than out-ranking
them.)

### 2.3 What ccstack must do about it

1. **Never present a project-scope permissions editor as if it can restrict.** If the user is
   editing project scope and a user-scope `allow` already grants the capability, the UI must say
   so inline: *"already allowed by `~/.claude/settings.json` — this scope cannot narrow it."*
2. **Show the union, attributed.** Every rule in the effective view carries its source file.
3. **When adding an `allow` at user scope, warn that it applies to every project.** This is the
   broadest possible grant in the system and the UI must not make it feel local.
4. **Offer "add a deny" as the narrowing affordance**, and state its coarseness honestly.

---

## 3. The evaluation pipeline — full order

Combining `settings.md` §4.2, the permission-modes doc, and the sandboxing doc. **Confidence:
High** (documented). Read top to bottom; **first match wins**.

| # | Stage | Outcome |
|---|---|---|
| 0 | **Protected-path check** (writes only) | Runs **before** allow rules. Allow rules never pre-approve it. Per mode: prompt / classifier / deny / allow — see §3.2 |
| 1 | **`deny` rules** (merged, all scopes) | Blocked. Nothing overrides. |
| 2 | **`ask` rules** (merged, all scopes) | Prompts — **even if a more specific `allow` also matches**. In `dontAsk`, **denied** instead. |
| 3 | **Org `ask` connector tools / MCP `requiresUserInteraction`** | Prompts in **every** mode including `bypassPermissions`; **denied** in `dontAsk` |
| 4 | **`allow` rules** (merged, all scopes) | Runs. *Except* in auto mode, where broad rules were dropped at entry (§3.3) |
| 5 | **Built-in read-only Bash set** | Runs, no prompt, every mode |
| 6 | **Mode default** | Per §3.2 |

**Rule specificity does not change the order.** A broad `deny` beats a narrow `allow`. This is
counter-intuitive and ccstack must surface it — see §8.3.

**PreToolUse hooks** do not bypass deny/ask. A hook exiting 2 *does* preempt allow rules.

### 3.1 The `rm -rf` circuit breaker

Removals targeting `/` or `$HOME` prompt in **every** mode, including `bypassPermissions` and
`auto`. As of **2.1.208** this also fires when the command contains command substitution
(`$(…)`, backticks) or process substitution (`<(…)`), whether the removal sits inside the
substitution (`echo "$(rm -rf ~)"`) or elsewhere in the same command. **Confidence: High.**

### 3.2 `defaultMode` × protected paths

`settings.md` §4.4 lists the mode semantics. The protected-path interaction is *not* there and
is load-bearing:

| Mode | Protected-path writes |
|---|---|
| `default` / `manual`, `acceptEdits`, `plan` | **Prompted** |
| `auto` | **Routed to the classifier** |
| `dontAsk` | **Denied** |
| `bypassPermissions` | **Allowed** (since 2.1.126; earlier versions prompted) |

**`permissions.allow` rules do not pre-approve protected-path writes.** The check runs before
allow-rule evaluation, so `Edit(.claude/**)` in any settings file does not change the table
above. In prompting modes, the dialog offers *"Yes, and allow Claude to edit its own settings
for this session"* — a session-scoped grant, not a settings change.

**Protected directories:** `.git`, `.config/git`, `.vscode`, `.idea`, `.husky`, `.cargo`,
`.devcontainer`, `.yarn`, `.mvn`, `.claude` (except `.claude/worktrees`).

**Protected files:** `.gitconfig`, `.gitmodules`; `.bashrc`, `.bash_profile`, `.bash_login`,
`.bash_aliases`, `.bash_logout`, `.zshrc`, `.zprofile`, `.zshenv`, `.zlogin`, `.zlogout`,
`.profile`, `.envrc`; `.npmrc`, `.yarnrc`, `.yarnrc.yml`, `.pnp.cjs`, `.pnp.loader.mjs`,
`.pnpmfile.cjs`, `bunfig.toml`, `.bunfig.toml`; `.bazelrc`, `.bazelversion`, `.bazeliskrc`;
`.pre-commit-config.yaml`, `lefthook.yml`, `lefthook.yaml`, `.lefthook.yml`, `.lefthook.yaml`;
`gradle-wrapper.properties`, `maven-wrapper.properties`; `.devcontainer.json`; `.ripgreprc`,
`pyrightconfig.json`; **`.mcp.json`, `.claude.json`**.

> **Direct consequence for ccstack.** `.claude/`, `.mcp.json`, and `.claude.json` — the files
> ccstack exists to edit — are all protected paths. ccstack writes them via its own file I/O,
> not through Claude Code, so the protection does not gate ccstack. But ccstack **must not**
> advise a user to add `Edit(.claude/**)` to "make editing easier": the rule is inert, and
> writing it teaches the user a false model.

### 3.3 `auto` mode drops broad allow rules — the user has this mode set

`~/.claude/settings.json` on this machine has `permissions.defaultMode: "auto"`. On entering
auto mode, Claude Code **drops** these allow rules for the duration:

- Blanket `Bash(*)` / `PowerShell(*)`
- Wildcarded interpreters, e.g. `Bash(python*)`
- Package-manager run commands
- **All `Agent` allow rules**

Narrow rules like `Bash(npm test)` carry over. Dropped rules are **restored on leaving auto
mode**. **Confidence: High** (documented).

**This is a live-state discrepancy ccstack must render.** The owner's corpus contains
`Bash(python:*)` (×2) and `Bash(node:*)` — wildcarded interpreters. In auto mode these are
inert. A ccstack view that shows them as "active" is wrong. The effective view must be
**mode-parameterized**, and the scope selector must expose which mode is being computed for.

Additionally, in `auto`:
- A separate **classifier model** (Sonnet 5 by default) reviews everything not resolved by
  stages 0–5. Classifier calls **cost tokens** and add a round-trip.
- After **3 consecutive** or **20 total** blocks, auto mode pauses and resumes prompting. Not
  configurable.
- Boundaries stated in conversation ("don't push") are treated as block signals but are **not
  stored as rules** — they are re-read from the transcript and can be **lost to context
  compaction**. Docs are explicit: *"For a hard guarantee, add a deny rule instead."*
  **ccstack should surface this as the reason to convert a spoken boundary into a `deny`.**

### 3.4 `defaultMode: "auto"` is ignored in project and local settings

**v2.1.142+**: `defaultMode: "auto"` in `.claude/settings.json` or `.claude/settings.local.json`
is **silently ignored** — *"so a repository cannot grant itself auto mode."* It must live in
`~/.claude/settings.json`. **Confidence: High** (documented; corroborated by a binary string:
*"repo-level settings cannot grant in Claude Code (and the ignored value would shadow your
user-level permission mode)"*).

**ccstack must flag this as drift, not render it as active.** A project file containing
`defaultMode: "auto"` is a no-op that *also silently shadows nothing* — the user believes they
configured something and did not.

### 3.5 Mode availability is gated outside settings

`auto` requires plan/model/provider eligibility *and*, on Team/Enterprise, an Owner toggle in
the claude.ai admin console. `bypassPermissions` cannot be entered from a session not started
with it. **ccstack cannot determine auto-mode eligibility from files alone** — it must present
`defaultMode: "auto"` as *"requested; availability depends on account and model"*, never as
*"active"*.

---

## 4. Managed-only lock keys

These are read **only** from managed settings. In user or project settings they are inert.
All verified present in the 2.1.215 binary (occurrence counts from `strings -a`).

| Key | Refs | Effect |
|---|---|---|
| `allowManagedPermissionRulesOnly` | 12 | User and project settings may not define `allow`/`ask`/`deny` **at all**. Only managed rules apply. Does **not** affect the MCP allowlist. |
| `allowManagedHooksOnly` | 15 | Only managed hooks, SDK hooks, and hooks from plugins force-enabled in managed `enabledPlugins` load. All user/project/other-plugin hooks blocked. |
| `allowManagedMcpServersOnly` | 11 | Only managed `allowedMcpServers` respected. `deniedMcpServers` still merges from all sources. |
| `sandbox.filesystem.allowManagedReadPathsOnly` | 8 | Only managed `allowRead` honored; `denyRead` still merges. |
| `sandbox.network.allowManagedDomainsOnly` | 16 | Only managed `allowedDomains` and managed `WebFetch(domain:…)` allow rules honored. Non-allowed domains **blocked without prompting**. Denied domains still merge. |
| `strictKnownMarketplaces` | 26 | Restricts which marketplace sources may be added/installed from. |
| `blockedMarketplaces` | 14 | Blocklist, checked **before download** — blocked sources never touch the filesystem. |
| `strictPluginOnlyCustomization` | 11 | `true` blocks skills, agents, hooks, and MCP servers from user/project sources (plugins + managed only). An array such as `["skills","hooks"]` locks only the named surfaces. |
| `disableSideloadFlags` | 7 | **2.1.193+** — rejects `--plugin-dir`, `--plugin-url`, `--agents`, `--mcp-config` at startup. Without it, users bypass `strictKnownMarketplaces` for a single run. |
| `allowAllClaudeAiMcps` | 3 | Loads claude.ai connectors alongside `managed-mcp.json` instead of suppressing them. |
| `forceRemoteSettingsRefresh` | 6 | Blocks startup until remote managed settings are freshly fetched; exits if the fetch fails. |
| `allowedChannelPlugins` | — | Allowlist of channel plugins that may push messages. **Replaces** the Anthropic default when set. Requires `channelsEnabled: true`. |
| `channelsEnabled` | — | Org-level channels enable. |
| `pluginTrustMessage` | — | Custom text appended to the plugin trust warning. |
| `policyHelper` | 21 | Script computing managed settings; **preempts every other managed source** (§4.1). |
| `wslInheritsWindowsSettings` | 19 | WSL reads the Windows policy chain in addition to `/etc/claude-code`. OS-policy delivery only. |

**Note the pattern:** the `allowManaged*Only` keys work by **discarding lower-scope
contributions**, not by out-ranking them. This is the *only* mechanism in the entire permission
system that performs subtraction across scopes. It is available to admins exclusively.

### 4.1 `policyHelper` preemption

When configured, a `policyHelper`'s output becomes **the only managed configuration for the
run** — it preempts server-managed settings, MDM plists, registry policy, and
`managed-settings.json` alike. Cross-source lock keys are read from its output only.
**Confidence: High** (documented). See `managed-policy.md` §3.

### 4.2 `disableBypassPermissionsMode` works from any scope

Unlike the keys above, this is **not** managed-only. *"A user can set it in their own settings
to lock themselves out of bypass mode."* Same for `permissions.disableAutoMode`. Only legal
value: the string `"disable"`. **ccstack may offer these as a user-scope self-restriction** —
one of the few genuinely safe-to-broaden-nothing toggles in this surface.

---

## 5. Workspace trust silently gates project grants — VERIFIED

`merge-semantics-tests.md` §8 established this empirically. The docs corroborate and extend it.

**What is gated:** `permissions.allow` and `permissions.additionalDirectories` in a project's
`.claude/settings.json`. These *grant capability*, so they apply only after the workspace trust
dialog is accepted. **`deny` and `ask` are never gated** — they only restrict.

**Observed message** (binary string, confirmed):

> `this workspace has not been trusted. Run Claude Code interactively here once and accept the
> trust dialog, or set projects[…]`

**Where trust lives:** `<config>/.claude.json` → `projects["<abs path>"].hasTrustDialogAccepted`.

**Trust keying and scope:**

| Situation | Trust key |
|---|---|
| Inside a git repo | The **git repository root** |
| Outside a repo | The directory Claude Code was started from |
| Started in `$HOME` | **Session-only**, never written to disk |

**Trusting a parent directory does not apply a nested project's allow rules.** This matters
directly here: `~/code/projects/.claude/settings.local.json` exists (README §1.4) as a parent of
~50 repos. Trust granted at `~/code/projects` does **not** propagate to
`~/code/projects/sample-app`.

### 5.1 `settings.local.json` — the subtle case

`settings.local.json` is normally *your* file, so its allow rules skip the trust check. But
**when the repository could have supplied it** — committed to git, or `.claude` is a symlink —
its allow rules and additional directories go through the trust check like project settings.

Claude Code runs `git` to determine this, and **only inside a folder already covered by an
accepted trust dialog**. So in an untrusted folder, `settings.local.json` allow rules are gated
**until you accept the dialog**. Two exceptions apply without trust:

1. The starting directory is **not inside a git repository**.
2. The session runs in **your own configuration home** — `$HOME`, or any directory whose
   `.claude` subdirectory you set as `CLAUDE_CONFIG_DIR`.

Only exception 2 applies *before* the dialog (it needs no git call).

**Version note:** before **2.1.207**, an untracked `.claude/settings.local.json` applied its
allow rules before dialog acceptance. **2.1.196–2.1.199** treated the file as
repository-supplied in configuration-home workspaces and ignored its allow rules.

### 5.2 ccstack requirement

**The scope selector must show trust state per project.** A file can be byte-perfect and
entirely inert. Specifically:

- Read `hasTrustDialogAccepted` from `<config>/.claude.json` — **read-only**; never write it.
  Granting trust on the user's behalf is granting capability without consent.
- Show an explicit **"untrusted — allow rules inert"** badge, not a subtle icon.
- When the user edits project-scope `allow` in an untrusted workspace, say so **before** saving.
- Detect the committed-`settings.local.json` case (`git ls-files --error-unmatch`) and the
  symlinked-`.claude` case, and render those local allow rules as trust-gated too.

---

## 6. Live corpus on this machine (harvested 2026-07-20)

### 6.1 User scope

`/Users/example/.claude/settings.json`:

```json
"permissions": { "allow": [], "defaultMode": "auto" }
```

Zero user-scope rules. **This is the safest possible user-scope posture** and ccstack should not
nudge it away from empty. The `"auto"` mode is what carries the risk profile here, not rules.

### 6.2 Project scope — 13 files scanned, 0 parse failures

Only **5 files** carry a `permissions` key at all:

| File | Contents |
|---|---|
| `~/code/projects/research-sandbox/.claude/settings.local.json` | 19 allow, `defaultMode: "acceptEdits"` |
| `~/code/projects/research-sandbox/proxy-logger/.claude/settings.local.json` | 1 allow, empty `deny`, empty `ask` |
| `~/code/projects/sample-app/.claude/settings.local.json` | 21 allow |
| `~/code/projects/portfolio/.claude/settings.local.json` | 2 allow |
| `~/code/projects/sample-workspace/.claude/settings.json` | **empty `allow` array** |

### 6.3 Rule-shape frequency — **43 rules total, all in `allow`**

| Count | Tool | Share |
|---|---|---|
| 39 | `Bash` | **90.7%** |
| 2 | `Read` | 4.7% |
| 1 | `mcp__node_repl__js` | 2.3% |
| 1 | `Skill(browse)` | 2.3% |

**Zero `deny` rules. Zero `ask` rules. Zero `additionalDirectories`.** One `defaultMode`
(`acceptEdits`, at local scope).

**Bash specifier form breakdown** (39 rules):

| Form | Count | Example |
|---|---|---|
| `cmd:*` prefix | 20 | `Bash(python:*)`, `Bash(npm install:*)`, `Bash(gh api *)` |
| Exact full command | 17 | `Bash(npm install)`, `Bash(node --check mockup0.html_0.js)` |
| `cmd *` space form | 2 | `Bash(bun run *)`, `Bash(gh repo *)` |

### 6.4 Five findings ccstack should act on

1. **The corpus is ~91% Bash.** The permissions editor must be a *Bash-command* editor first.
   A generic tool-picker is the wrong primary affordance.
2. **`allow`-only, everywhere.** Not one deny or ask rule exists across 13 files. Every rule in
   the owner's corpus **broadens**. ccstack's UI defaults must not compound this — the
   "add rule" flow should present deny/ask with equal weight, not bury them.
3. **Escaped metacharacters are live.** Real rules contain `\(`, `\)`, `\\n`:
   `Bash(echo "mockup8: $\(curl … \)")`, and
   `Bash(curl -s -o /dev/null -w "%{http_code}\\n" http://localhost:4599/mockup7.html)`.
   These came from "Yes, don't ask again" (2.1.202+ escapes gitignore metacharacters). **ccstack
   must round-trip these byte-faithfully and must not "helpfully" unescape them.**
4. **Two dangerous-looking rules are live:** `Bash(rm:*)` and `Bash(curl:*)` in
   `research-sandbox`. Both are exactly the shapes the docs warn about (`curl` argument
   constraints are fragile; `rm:*` is unbounded). **This is a real finding for the owner and a
   day-one acceptance check for ccstack's linter.** ccstack should flag them — and must not
   auto-remove them.
5. **`Bash(: no-op, *)` and `Bash(python3 -)`** are junk/near-junk entries — artifacts of
   approval flows. A "rules that never match anything real" lint is worth building.

### 6.5 Managed scope

`/Library/Application Support/ClaudeCode/` **does not exist**. Re-verified 2026-07-20 alongside
`/etc/claude-code/` and `managed-settings.d/`. No managed policy is in force on this machine.
**ccstack must treat the managed tier as optional-and-absent by default, and must never create
these paths.** See `managed-policy.md`.

---

## 7. Version gating and effect timing

| Behavior | Version |
|---|---|
| Read/Edit deny also blocks Edit-on-same-path incl. creation | 2.1.208+ |
| File checks match only `Edit(path)` / `Read(path)`; `Write`/`NotebookEdit`/`Glob` accepted-but-never-matched | 2.1.210+ |
| "Yes, don't ask again" escapes gitignore metacharacters | 2.1.202+ |
| `rm -rf` circuit breaker extended to `$(…)`, backticks, `<(…)` | 2.1.208+ |
| `defaultMode: "auto"` ignored in project/local settings | 2.1.142+ |
| `manual` alias for `default` | 2.1.200+ |
| `settings.local.json` relocated to git repo root | 2.1.211+ |
| Untracked `settings.local.json` no longer applies allow rules pre-trust | 2.1.207+ |
| Protected-path writes allowed in `bypassPermissions` | 2.1.126+ |
| `disableSideloadFlags` | 2.1.193+ |
| MCP `requiresUserInteraction` denied in `dontAsk`, prompts in bypass | 2.1.199+ |
| Managed settings parse tolerantly (strip invalid entry, keep rest) | 2.1.169+ |
| Auto mode: `git commit --amend` blocked when HEAD already pushed | 2.1.198+ |
| Auto mode: pushing to any branch of the working repo allowed by default | 2.1.211+ |

**Effect timing.** Settings files are **watched live** — `merge-semantics-tests.md` §6 proved
`ConfigChange` fires on mid-session edits, in a headless `-p` run. Permission rule edits
therefore apply **without a new session**. **Confidence: High.**

**Not proven:** that every *consumer* re-derives from the re-read file. `ConfigChange` proves
re-read, not re-derivation. **Honest UI copy: "applies live."** Do not claim "takes effect
immediately for all surfaces."

---

## 8. How ccstack must READ and present permissions

### 8.1 Reading

1. Resolve the config root from `CLAUDE_CONFIG_DIR ?? ~/.claude`. Never hardcode.
2. Walk the **ancestor chain from cwd upward** for project scopes (README §1.4 — nested scopes
   are real on this machine).
3. Resolve `settings.local.json` at the **git repo root**, de-worktreed
   (`git rev-parse --path-format=absolute --git-common-dir`). Surface stale subdirectory copies
   from pre-2.1.211 as drift.
4. Read `hasTrustDialogAccepted` per project from `<config>/.claude.json`. **Read-only.**
5. Preserve unknown keys and byte-level rule text. **Never round-trip a rule through a typed
   struct** — escapes are load-bearing (§6.4.3).

### 8.2 Computing the effective set

The effective set is a function of **(scopes, cwd, mode, trust)** — not of files alone.

```
effective(cwd, mode) =
    concat_dedupe(deny  from all scopes)          # never gated
  + concat_dedupe(ask   from all scopes)          # never gated
  + concat_dedupe(allow from all scopes
                  MINUS untrusted project/local allow      # §5
                  MINUS broad rules dropped by auto mode)  # §3.3
  + implicit built-in read-only Bash set                   # §1.1
  + protected-path overlay (mode-dependent)                # §3.2
```

**There is no CLI oracle** (`merge-semantics-tests.md` §8.6). `claude doctor` reports install
health; `--debug` emits nothing about settings resolution. **Golden-fixture tests are mandatory,
not optional**, and — carrying forward the lesson from the merge-test false negative — the
harness must **assert the fixture, not just the outcome.**

One usable side channel exists for *hooks* (`--debug hooks` prints
`Matched N unique hooks … (M before deduplication)`). No equivalent exists for permission rules.

### 8.3 Presenting it

Every row in the effective-permission view must carry:

| Column | Why |
|---|---|
| **Rule text** (verbatim, unescaped-never) | The escapes matter |
| **Bucket** (deny / ask / allow) | Determines evaluation stage |
| **Source file** (absolute path) | A `/path` anchor is *meaningless* without it — `settings.md` §4.3 |
| **Resolved anchor**, for `Read`/`Edit` | `Read(/secrets/**)` in user settings means `~/.claude/secrets/**`, not the project's |
| **Provenance tag** | Reuse Claude Code's own vocabulary — verified in the binary: `userSettings` (201), `policySettings` (150), `localSettings` (147), `projectSettings` (111), `flagSettings` (77), `remoteSettings` (5). Do not invent synonyms. |
| **Active / inert** + reason | Untrusted workspace · dropped by auto mode · accepted-but-never-matched (`Write(path)`) · shadowed by a broader deny |

Plus three global banners when applicable:

- **"Deny beats allow regardless of specificity."** Shown whenever both exist.
- **"Built-in read-only commands always run"**, with the list.
- **"Mode: auto — N broad allow rules are currently dropped"**, enumerated.

---

## 9. What ccstack must REFUSE to do — hard specification

These are not preferences. Each corresponds to a way this surface silently grants capability.

| # | Refusal | Rationale |
|---|---|---|
| 1 | **Never write a permission change without showing a diff first, and never apply without explicit confirmation.** | Every rule here is a capability grant. No silent writes, no auto-save, no optimistic UI. |
| 2 | **Never broaden without an explicit, separate confirmation naming the blast radius.** Adding to `allow` at user scope must say *"applies to every project on this machine."* | §2.2 — user-scope allow is the broadest grant in the system and is not narrowable downward. |
| 3 | **Never remove or weaken a `deny` or `ask` rule as a side effect** of any other operation — reformatting, dedup, migration, "cleanup", scope-move. Deny removal is always a foreground, confirmed action. | Deny is the *only* cross-scope narrowing primitive users have. |
| 4 | **Never grant workspace trust.** Read `hasTrustDialogAccepted`; never write it. Never offer a "trust this workspace" button. | §5 — trust is the gate that makes project allow rules real. Granting it is granting every allow rule in the repo at once, including ones a `git pull` just introduced. |
| 5 | **Never write `~/.claude.json`.** | README §1.3 — credentials, `userID`/`machineID`, verbatim prompt text; rewritten constantly by live sessions. Trust state lives there; read it, do not write it. |
| 6 | **Never create `/Library/Application Support/ClaudeCode/` or any managed path**, and never write to one that exists. | §6.5, `managed-policy.md` §5 — that is a policy surface requiring admin. Creating it fabricates organizational policy. |
| 7 | **Never normalize, unescape, or "clean up" rule strings.** Round-trip byte-faithfully. | §6.4.3 — live rules contain `\(`, `\)`, `\\n` that are semantically required. |
| 8 | **Never present a computed effective set as authoritative without the mode and trust it was computed under.** | §8.2 — the set is a function of mode and trust, and no CLI oracle exists to check it. |
| 9 | **Never suggest `Edit(.claude/**)`** or any allow rule as a way to make protected-path writes work. | §3.2 — the rule is inert; suggesting it teaches a false model. |
| 10 | **Never auto-remove a rule the linter flags as dangerous** (`Bash(rm:*)`, `Bash(curl:*)`). Flag, explain, offer — never act. | §6.4.4 — these are live in the owner's corpus and may be deliberate. |
| 11 | **Never write `defaultMode: "auto"` into project or local settings.** Offer to place it at user scope instead. | §3.4 — silently ignored there; writing it creates a config the user believes is active and is not. |
| 12 | **Never claim a permission change "takes effect immediately."** Say "applies live." | §7 — re-read is proven; re-derivation by every consumer is not. |

### 9.1 One additional guard specific to this owner

`defaultMode: "auto"` is set at user scope, and `skipDangerousModePermissionPrompt: true` is
also present in `~/.claude/settings.json`. That second key suppresses the one-time
bypass-permissions responsibility dialog. **ccstack should surface this pairing in a security
summary** — not to change it, but because it is exactly the kind of accumulated posture that is
invisible from the CLI and is the product's stated reason to exist.

---

## 10. Doc-vs-reality: discrepancies and gaps

### 10.1 The precedence chain does not govern rule conflicts — a real trap

The settings docs present a clean 5-tier precedence list, and it is correct **for scalar keys**.
It is **wrong as a mental model for permission rules**, where deny/ask/allow ordering is
evaluated over the merged set and is tier-blind. A user-scope `deny` beats a managed-scope
`allow`. Any ccstack UI that renders permissions inside a generic "precedence" component will
mislead. **Permissions need their own view.**

### 10.2 The schema regex is stricter than the runtime

Carried from `settings.md` §10.3, restated because it bites here: the `permissionRule` regex
does not admit the documented tool-name globs (`*`, `mcp__*`) for deny/ask rules. **ccstack must
validate against runtime semantics and must not reject a rule solely because the schema pattern
fails.** Rejecting a valid `deny` rule on schema grounds would be a security regression.

### 10.3 `settings.md` §4.4's `auto` description is thin

It says *"Auto-approves with background safety checks that the action matches your request."*
True but incomplete in a way that matters: it omits that **broad allow rules are dropped** on
entry (§3.3) and that **protected-path writes route to the classifier** (§3.2). Both change the
effective set. Treat this document's §3 as the operative description.

### 10.4 Could not verify

| Claim | Status |
|---|---|
| Exact `Tool(param:value)` matching for **every** tool's input schema | **Unverified.** Documented generally; not exhaustively tested per tool. |
| Whether a mid-session permission edit re-filters an **already-built** tool list | **Unverified.** `ConfigChange` proves re-read only (`merge-semantics-tests.md` §6). Testing needs an interactive session; that path prompts for a fresh login, which was not pursued — initiating a login in a research sandbox is not safe or reversible. |
| Auto-mode classifier behavior end-to-end | **Not testable offline.** Server-side model; the block lists here are documentation, not observation. `claude auto-mode defaults` prints the rule lists as JSON and is the closest local oracle — **not run** (it is a real subcommand and safe, but was out of scope for a read-only pass; ccstack may shell out to it). |
| Managed-tier behavior of any kind | **Not observable on this machine** — no managed settings exist (§6.5). All managed claims are documentation + binary-string verified, never behaviorally verified. |

---

## 11. Sources

- `https://code.claude.com/docs/en/permissions.md` — rule grammar, merge, managed-only settings,
  read-only commands, workspace trust
- `https://code.claude.com/docs/en/permission-modes.md` — all modes, protected paths, auto-mode
  classifier, mode availability
- `https://code.claude.com/docs/en/sandboxing.md` — permission/sandbox interaction (§3)
- `https://code.claude.com/docs/en/server-managed-settings.md` — managed tier
- Binary `strings -a /Users/example/.local/share/claude/versions/2.1.215` — all managed-only
  key names, provenance vocabulary, trust-gate message
- Live corpus: `~/.claude/settings.json`, 13 files under `~/code/projects/*/.claude/`
- `settings.md` §4 (grammar), `merge-semantics-tests.md` §4/§6/§8 (empirical merge + trust)

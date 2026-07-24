# Formats research — index and findings

> Produced 2026-07-20 against **Claude Code 2.1.215** by four parallel research agents,
> cross-checking official docs (code.claude.com) against the live corpus on this machine
> (`~/.claude`, `~/.claude.json`, `~/code/projects/*`). Everything was read-only; nothing in
> the live setup was modified. Where docs and reality disagreed, reality won and is flagged.
> Usernames, project names, and absolute paths in the published examples are neutral placeholders;
> the observed shapes, counts, and behavior are unchanged.
>
> This completes **step 1 of `docs/HANDOVER.md` → "Pending work"**. It supersedes
> `docs/cc-surface-facts.md`, which was summary-level and is now partly wrong (see §2).

## The documents

| Doc | Lines | Covers |
|---|---|---|
| `skills.md` | 633 | SKILL.md frontmatter (documented + observed), layout, `$ARGUMENTS`, precedence/shadowing, symlinks, **`skillOverrides`** |
| `agents.md` | 494 | Agent frontmatter, plugin-agent field drops, `memory`, name collisions, live reload |
| `plugins.md` | 1004 | `plugin.json` schema, component inventory, `installed_plugins.json` v2, **`enabledPlugins` tri-state**, join anomalies |
| `marketplaces.md` | 827 | `marketplace.json` schema, source types, self-hosting via `file:///`, `claude plugin` CLI, trust/blocklist |
| `settings.md` | 880 | 125-key reference, precedence chain, **merge semantics with confidence grades**, `permissions` grammar |
| `hooks.md` | 789 | **30 events**, 6 handler types, matcher syntax, security gates, dedup rules |
| `mcp.md` | 438 | `.mcp.json` vs `~/.claude.json`, transports, trust gate, **why ccstack must not write `~/.claude.json`** |
| `memory.md` | 369 | Load order, `@import`, `.claude/rules` `paths:`, auto-memory, `claudeMdExcludes` |
| `transcripts.md` | 419 | Path-encoding rule (lossy), session `.jsonl` schema, never-write paths, analytics feasibility |
| `merge-semantics-tests.md` | 427 | **Empirical** merge-rule tests in an isolated sandbox — resolves every Medium/Low rule below to High |

## Verification status

Claims were spot-verified by the orchestrator directly against the 2.1.215 Mach-O binary
(`strings -a`) and the filesystem:

- `skillOverrides` — **confirmed** (32 occurrences; all four states `on`/`name-only`/
  `user-invocable-only`/`off`; both documented error strings present).
- All **30 hook events** claimed in `hooks.md` — **confirmed**, exact-match, zero unverified.
- All **6 handler types** (`command`, `http`, `mcp_tool`, `prompt`, `agent`) — confirmed.
- The four **agent name collisions** in `~/code/projects/sample-workspace` — confirmed on disk.
- `~/.claude.json` shape, `skillUsage`/`pluginUsage` counters, nested project scopes —
  confirmed by direct inspection.

Confidence grading is used inside `settings.md` §2 and `hooks.md` for merge rules that could
not be verified from documentation. **Those rules have since been resolved empirically** —
see `merge-semantics-tests.md`, which ran them against a real `claude` binary in a sandbox
isolated via `CLAUDE_CONFIG_DIR`. Every one moved to High confidence, including `sandbox.*`
(was Low). Two documented behaviours were *refuted* — see §1.9 below.

---

## 1. Findings that change the build

### 1.1 There IS a native per-skill toggle — `skillOverrides` (corrects a LOCKED decision)

`HANDOVER.md` and `cc-surface-facts.md` §2 both state there is no native per-skill toggle and
prescribe moving directories to `skills-disabled/`. **False as of 2.1.215.** `skillOverrides`
is a settings key mapping skill name → `"on" | "name-only" | "user-invocable-only" | "off"`,
works per scope, and is what the native `/skills` TUI writes.

Consequences:
- The product's headline control becomes **non-destructive, reversible, and consistent with
  the native UI** instead of a risky directory move. This is a simplification.
- `skills-disabled/` demotes to a niche fallback. Its risks are real and documented in
  `skills.md` §9.2 (non-atomic move; breaks absolute-path references — gstack's own preamble
  references `~/.claude/skills/gstack/bin/…`; symlinked skills silently re-enable on
  reinstall; invisible to `/skills`).
- **It does not cover plugin-provided skills.** For those, plugin-level enable/disable or
  "adopt into truth repo" remain the only levers.
- **Open design question:** the control is 4-state, but the locked design specifies
  "space toggles focused row". The design system does not define a 4-state row control.

### 1.2 Plugin enablement is tri-state, and scope axes are independent

- `enabledPlugins` values mean: `true` = enabled here, `false` = **actively disabled here**,
  **absent** = no opinion, defer down the chain. `false` ≠ absent. Every per-scope toggle in
  the 400px panel must be **on / off / inherit**, not a checkbox.
- **Install scope and enablement scope are independent axes** — live proof:
  `marketing-skills@marketingskills` is installed at project scope but enabled in *user*
  settings. Model them as two columns, never one "scope" field.
- Enablement is **cwd-dependent**, so a global "enabled" boolean is meaningless; the scope
  selector must drive the computation.

### 1.3 ccstack must never write `~/.claude.json` (hard rule)

206,793 bytes, 96 top-level keys, `migrationVersion: 13`, `numStartups: 2785`. It mixes the
few config keys ccstack needs with `oauthAccount` (credentials), `userID`/`machineID`, and
`lastSessionFirstPrompt` (**verbatim prompt text**), and is rewritten constantly by any live
session — so read-modify-write races destroy CLI-written fields.

Every mutation has a safer route (`mcp.md` §6): write `enabledMcpjsonServers` /
`disabledMcpjsonServers` into ccstack-owned settings files; shell out to `claude mcp
add|remove` for user/local servers; write project `.mcp.json` directly (the one MCP file
ccstack owns); `claude mcp reset-project-choices` to reset approvals.

> **This forces a spec edit.** `spec.md` §5 says "before first adoption of any live file:
> automatic backup commit of current live state." That rule **must exclude `~/.claude.json`** —
> backing it up means committing credentials and verbatim prompt text to git, which violates
> the owner's global hard rule on secrets.

### 1.4 Nested ancestor scopes are real

`~/code/projects/.claude/settings.local.json` exists — a parent of ~50 repos. `sample-monorepo`
carries `.mcp.json` at root, `frontend/`, and `backend/`, plus a nested
`website/.claude/settings.json`. The effective-config engine must walk the **ancestor chain
from cwd upward**, not assume `{global, project}`. This affects the scope-selector UI (the
design assumes a flat "Global + linked projects" list) and the golden-fixture matrix.

### 1.5 The live corpus already contains drift — the product thesis is validated

Every one of these is live on this machine and invisible from the CLI:

| Anomaly | Instance |
|---|---|
| **Orphan `enabledPlugins` key** | `"frontend-design@claude-code-plugins": true` in `sample-monorepo/website` — marketplace `claude-code-plugins` doesn't exist (real name: `claude-plugins-official`); stale key from a rename |
| **Agent name collisions** | 4 pairs in `~/code/projects/sample-workspace/.claude/agents/` (`report-validator`, `report-generator`, `github-agent`, `slack-agent`) across `oncall/` and `rm/` — genuinely different agents, only one of each loads, chosen by filesystem read order |
| **Enabled-but-not-installed / installed-but-disabled** | both present |

"Detect orphans + duplicate names" should be a named acceptance check. ccstack can fix real
bugs in the owner's own setup on day one. Note: ccstack **cannot** predict which colliding
agent wins — report the ambiguity, never guess.

### 1.6 Analytics is far cheaper than the spec assumed

`~/.claude.json` already carries `skillUsage` (117 entries: `usageCount` + `lastUsedAt`),
`pluginUsage` (29), and `agentLastUsed` — no transcript mining needed for basic usage data.
Analytics stays deferred, but the SQLite index should not be over-built for a problem that is
largely already solved. Caveat: the `skillUsage` keyspace mixes bare (`brainstorming`) and
namespaced (`superpowers:brainstorming`) ids, so skill identity must be reconciled anyway.

### 1.7 Transcript paths are lossy and worktree-aware

`encoded = re.sub(r'[^A-Za-z0-9]', '-', abs_path)` — verified 36/36. Because `/`, `.`, `_`,
and space all map to `-`, **the encoding cannot be inverted**; get real paths from the `cwd`
field inside records. In git worktrees the directory encodes the *worktree path* while `cwd`
holds the *git root* — so grouping by project must group on `cwd`, or one repo's sessions
scatter across several directories. Relevant given the owner's worktree-heavy workflow.

### 1.8 Smaller corrections

- **Agents live-reload** (watcher on `agents/` dirs; next delegation picks up edits) —
  `cc-surface-facts.md` §8 omits this. Only new *directories* need a restart.
- **Hooks in settings files LIVE-RELOAD in 2.1.215 — they do NOT need a new session.**
  Corroborated empirically (`ConfigChange` fired twice on mid-session edits). This contradicts
  `spec.md` §4's control-mechanics table and `cc-surface-facts.md` §8, both of which say hooks
  require a new session. Only *plugin* `hooks/hooks.json` needs a reload/new session.
  **The honest-constraints UI copy must be updated accordingly** — this is a spec edit.
- **Matcher objects with `when` do not exist.** `cc-surface-facts.md` §4 claims they do;
  `$defs.hookMatcher` is `additionalProperties: false` with only `matcher` and `hooks`. The
  intended field is `if`, a *handler* field. Building a matcher-object editor would emit
  configs Claude Code rejects outright.
- **Reuse Claude Code's own provenance vocabulary** (`userSettings`/`projectSettings`/
  `localSettings`/`flagSettings`/`policySettings`, plus the `hookSource` tag) so ccstack's
  provenance column matches `/hooks` and `/doctor` instead of inventing synonyms.
- **Hooks: 30 events, not ~6**, and 6 handler types including `mcp_tool`, `prompt`, `agent`.
- **Undocumented frontmatter is in active use** (`preamble-tier`, `version`, plus dead keys
  and a shipped bug in an official Anthropic plugin). Readers must preserve unknown keys
  byte-faithfully; never round-trip through a typed struct.
- No plugin on this machine ships `hooks/hooks.json`, so plugin-hook examples come from docs.

---

### 1.9 Merge semantics are now empirically pinned — and the docs are wrong twice

`merge-semantics-tests.md` tested every unverified merge rule against a real binary in a
sandbox. All moved to **High**:

| Rule | Result |
|---|---|
| `hooks` across user/project/local | **Union** — all tiers fire |
| Open maps (`enabledPlugins`, `skillOverrides`, `modelOverrides`, …) | **Deep-merge per key**; higher tier wins per key |
| `permissions.additionalDirectories` | **Concat + dedupe** |
| `sandbox.*` | **Deep-merge** (was Low — `settings.md`'s "render per-source" advice no longer applies) |
| `skillOverrides` timing | Settings **watched live**; `ConfigChange` fires mid-session |

**Two upstream doc refutations**, both load-bearing:
1. Hook dedup is **not** `command`+`args` alone — **`if` is part of the dedup key**, proven by
   a handler firing twice. Anthropic's own `security-guidance` plugin ships five handlers whose
   `command` differs only by `if`; an engine following the documented rule collapses them to
   one and **under-reports by four**.
2. `prompt`/`agent`/`mcp_tool` handlers **are** deduped, contrary to docs.

**There is no CLI oracle for merged settings.** `claude doctor` covers install health only;
`--debug` emits nothing about settings resolution; `claude plugin list` reports installed
state, not declared config. The effective-config engine therefore has **nothing to check
itself against** — golden-fixture tests are mandatory, not optional. (One usable side channel:
`--debug hooks` prints `Matched N unique hooks … (M before deduplication)`.)

Also: **workspace trust silently gates `permissions.additionalDirectories`** — an untrusted
workspace ignores the entry entirely. A correct settings file can be inert, so ccstack must
surface trust state on the scope selector.

Method note worth carrying into the build: the agent's first dedup test produced a **false
negative** (a heredoc ate backticks, so a stale fixture was read). Its fix — *assert the
fixture, not just the outcome* — should be a rule in ccstack's own test harness.

## 2. Status of `cc-surface-facts.md`

Superseded. Known-wrong lines: §2 (per-skill toggle), §8 (agents not listed as live-reload),
§4 (event list drastically incomplete). Keep it only as the original index; treat these
`formats/` docs as authoritative.

## 3. What this does NOT change

The architecture (truth repo + materializer + derived index), the delivery model, and the
locked design system all survive intact. What changed is **mechanisms**: the skills toggle
gets safer, the plugin/skill toggle UI gets one notch more complex, the MCP write path gets
narrower, and the scanner's scope model gets broader.

## 4. Open decisions before `docs/plan.md` can be frozen

1. **Skill toggle UI** — `skillOverrides` is 4-state; the locked design specifies a binary
   space-toggle. Proposal: Space cycles `on`↔`off`, a menu picks the two intermediate states.
   Needs an owner call, since it touches the locked design.
2. **Nested ancestor scopes** — support in the first build, or defer and keep a flat scope
   model? Affects scanner, fixtures, and scope selector.
3. **Spec edit for the `~/.claude.json` backup exclusion** (§1.3) — mandatory, not optional.
4. ~~**Empirical merge-test harness**~~ — **DONE**, see `merge-semantics-tests.md` and §1.9.
   All rules pinned to High confidence. The follow-on for the plan is that golden-fixture
   tests are the *only* verification path (no CLI oracle exists), and the harness must assert
   fixtures as well as outcomes.

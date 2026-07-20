# Surface inventory — everything Claude Code lets you configure

> The complete list of what ccstack must eventually manage, derived from the official docs
> index (120 pages, `https://code.claude.com/docs/en/claude_code_docs_map.md`), the
> authoritative `.claude` directory map (`/en/claude-directory`), and verification against the
> installed 2.1.215 binary.
>
> **Purpose:** you cannot plan units for surfaces you have not enumerated. This is the
> checklist the plan is built from, and the answer to "are we done?".
>
> Status legend — **Researched** = a `docs/formats/*.md` exists · **In progress** = wave 2
> agents running · **Gap** = known, not yet researched · **N/A** = not config.

---

## 1. The `.claude` directory, per the official map

Verbatim from `/en/claude-directory`. Badges are Claude Code's own: *committed* (share with
team), *gitignored*, *local only*, *Claude writes* (runtime — ccstack must not clobber).

### Project scope

| Path | Badge | What it is | Status |
|---|---|---|---|
| `CLAUDE.md` | committed | Project instructions, loaded every session | Researched (`memory.md`) |
| `.mcp.json` | committed | Project-scoped MCP servers | Researched (`mcp.md`) |
| `.worktreeinclude` | committed | Gitignored files to copy into new worktrees | **Gap** |
| `.claude/settings.json` | committed | Permissions, hooks, statusline, model, env, outputStyle | Researched (`settings.md`) |
| `.claude/settings.local.json` | gitignored | Personal overrides | Researched (`settings.md`) |
| `.claude/rules/*.md` | committed | Path-scoped rules (`paths:` frontmatter) | Researched (`memory.md`) |
| `.claude/skills/<name>/SKILL.md` | committed | Skills (+ bundled supporting files) | Researched (`skills.md`) |
| `.claude/commands/*.md` | committed | Slash commands (legacy — same mechanism as skills) | In progress |
| `.claude/output-styles/` | committed | Custom system-prompt styles | In progress |
| `.claude/agents/*.md` | committed | Subagents | Researched (`agents.md`) |
| `.claude/workflows/` | committed | Workflows | In progress |
| `.claude/agent-memory/<agent>/MEMORY.md` | **Claude writes** | Per-subagent memory | In progress |

### User scope

| Path | Badge | What it is | Status |
|---|---|---|---|
| `~/.claude.json` | local only | MCP servers, per-project trust + telemetry | Researched — **read-only, never write** (D3) |
| `~/.claude/CLAUDE.md` | local only | Global instructions | Researched (`memory.md`) |
| `~/.claude/settings.json` | local only | Global settings | Researched (`settings.md`) |
| `~/.claude/keybindings.json` | local only | Custom keybindings | In progress |
| `~/.claude/themes/` | local only | Custom themes | In progress |
| `~/.claude/projects/<enc>/memory/` | **Claude writes** | Auto memory | Researched (`transcripts.md`, `memory.md`) |
| `~/.claude/{rules,skills,commands,output-styles,agents,workflows,agent-memory}/` | local only | Global equivalents of the project dirs | Mixed — see above |

> **Config root is configurable** (D5): every `~/.claude` above resolves through
> `--claude-dir` → `CCSTACK_CLAUDE_DIR` → `CLAUDE_CONFIG_DIR` → `~/.claude`.

---

## 2. Surfaces by control type

### 2.1 Researched (wave 1 — 10 docs, ~6.7k lines)

| Surface | Doc | Toggle mechanism |
|---|---|---|
| Skills | `skills.md` | **`skillOverrides`** (4-state, per scope) — *not* for plugin skills |
| Agents | `agents.md` | File move / plugin disable. No native toggle |
| Plugins | `plugins.md` | `enabledPlugins` — **tri-state** (true/false/absent) |
| Marketplaces | `marketplaces.md` | `extraKnownMarketplaces`, `claude plugin marketplace` |
| Settings | `settings.md` | 125 keys, 5-tier precedence, per-key merge class |
| Hooks | `hooks.md` | 30 events, 6 handler types. Settings hooks **live-reload** (D4) |
| MCP | `mcp.md` | `.mcp.json` + `enabled/disabledMcpjsonServers` |
| Memory | `memory.md` | File edits, `@import`, `claudeMdExcludes` |
| Transcripts | `transcripts.md` | **Runtime — never write** |
| Merge semantics | `merge-semantics-tests.md` | Empirically pinned, all High confidence |

### 2.2 In progress (wave 2)

| Surface | Why it matters |
|---|---|
| Output styles | Replaces the system prompt — high impact, `outputStyle` settings key |
| Statusline | `statusLine` object + the JSON payload contract |
| Themes / keybindings | User-level personalisation, own file formats |
| Terminal config | Spinner/notification/meta-key settings |
| Commands | Legacy vs skills; ccstack should offer the migration |
| Workflows | Least-documented surface |
| Agent memory | **Claude writes it** — clobber risk |
| Permissions | Highest-stakes surface; a wrong toggle weakens security |
| Sandboxing | 508 binary refs; deep-merge confirmed |
| Managed policy | **Read-only**; must show "locked by policy" |
| LSP | `.lsp.json`; user has 2 LSP plugins installed |
| Monitors | `monitors/monitors.json` |
| Channels | `allowedChannelPlugins` is tri-state |
| Scheduled tasks / routines | May be runtime/session-scoped, not config |

### 2.2b Tier verdicts from wave 2 — the classification the scanner must encode

Getting a surface into the wrong tier is a **data-loss bug**, so these verdicts belong in the
scanner's type model, not the UI. Established so far:

| Surface | Tier | Note |
|---|---|---|
| Skills, agents, settings, hooks, MCP (`.mcp.json`), commands, output styles, statusline, themes, keybindings, LSP, monitors, `.worktreeinclude` | **Editable config** | ccstack owns the write path |
| Workflows (`.claude/workflows/*.js`) | **Editable config** — but **JavaScript**, not markdown | Effect timing is **next session**, not live |
| Managed settings / `managed-settings.d/` | **Read-only policy** | Must render as *locked by policy*, never editable |
| `~/.claude.json` | **Read-only** (D3) | Credentials + verbatim prompt text; never write, never back up |
| Agent memory (`.claude/agent-memory/`) | **Runtime — Claude writes** | Display only; ccstack must not author |
| Auto memory (`~/.claude/projects/<enc>/memory/`) | **Runtime — Claude writes** | Display only |
| Transcripts, session `workflows/scripts/` | **Runtime** | Never write (`transcripts.md` §4) |
| Cloud routines | **Out of scope** | Pure server-side state, no local file. Link out |
| Desktop scheduled tasks | **Read-only** | App-managed; direct users to the Desktop app |
| Session `/loop` crons | **Out of scope** | Session-scoped, expire |

### 2.3 Known gaps — not yet commissioned

| Surface | Note |
|---|---|
| `.worktreeinclude` + worktree settings | `worktree.baseRef` is live in the user's settings. Git-only; a `WorktreeCreate` hook bypasses the file |
| Plugin **dependencies** | `plugin.json`/marketplace dependency declarations with version constraints; auto-resolved on install. Affects the "safe to disable?" question — disabling a plugin others depend on |
| Plugin **relevance** | `relevance` block in marketplace entries; suggestion engine, allowlisted via managed settings (v2.1.152+) |
| Plugin hints | CLI-emitted install markers. Probably out of scope — not user config |
| Agent teams | `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` is set in the user's env |
| Model config | `model`, `availableModels`, `modelOverrides`, `fallbackModel` (non-merging — a trap) |
| Debug/doctor | `/doctor`, `--debug` categories — an *oracle* for ccstack, not a surface to edit |

---

## 3. What this changes about the plan

1. **The nav is bigger than the design assumed.** `design-guidelines.md` lists seven nav items
   (Skills · Agents · MCP · Hooks · Plugins · Settings · Memory). The real inventory is roughly
   double. The nav needs grouping, not seven more flat entries — a decision to take once wave 2
   lands and the true count is known.
2. **Surfaces are not equal.** Three tiers, and they want different UI:
   - **Editable config** — skills, agents, settings, hooks, MCP, commands, output styles.
   - **Read-only / policy** — managed settings. Must render as locked, never as editable.
   - **Runtime, Claude-written** — agent memory, auto memory, transcripts, possibly routines.
     ccstack **displays** these and never writes them.
   Getting an item into the wrong tier is a data-loss bug, so tier assignment belongs in the
   scanner's type model, not in the UI layer.
3. **Several surfaces have no local corpus** (`output-styles/`, `workflows/`, `themes/`,
   `keybindings.json`, `agent-memory/` are all absent on this machine). The app must handle
   "surface supported but empty" as a first-class state — an empty list with an explanation and
   a create action, never a blank panel.
4. **Build order stays as the spec has it** (read paths → control surfaces → materializer),
   but the *control surfaces* step now has a longer queue. Order within it by leverage:
   Skills → Plugins → Settings → MCP → Hooks → Memory (spec §9), then the wave-2 surfaces by
   how often the owner actually touches them.

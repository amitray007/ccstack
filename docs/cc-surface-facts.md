# Claude Code Configuration Surface — Fact Sheet

> Researched July 2026 by claude-code-guide agent from official docs (code.claude.com).
> Reference for the config-manager app design. Verify version-gated items against installed CC version.

## 1. settings.json hierarchy

Precedence (highest → lowest):
1. **Managed** (enforced): macOS `/Library/Application Support/ClaudeCode/managed-settings.json` (+ `managed-settings.d/`, MDM)
2. CLI args (session only)
3. `.claude/settings.local.json` (project-local, gitignored)
4. `.claude/settings.json` (project, shared)
5. `~/.claude/settings.json` (user-global)

- Most keys **live-reload** on file change. Read-once: `model` (use `/model`), `outputStyle` (rebuild on `/clear`).
- Arrays **merge across scopes** (concat + dedupe), never override.
- 100+ top-level keys. Schema: https://json.schemastore.org/claude-code-settings.json
- Source: https://code.claude.com/docs/en/settings

## 2. Skills

- Locations: `~/.claude/skills/<name>/SKILL.md`, `.claude/skills/<name>/SKILL.md`, `<plugin>/skills/<name>/SKILL.md` (namespaced `/plugin:skill`).
- Frontmatter: `description`, `disable-model-invocation`, `tools`, `model`. `$ARGUMENTS` supported.
- **No native per-skill enable/disable** — only file removal, `disableBundledSkills`, or plugin uninstall.
- Skills ARE slash commands (unified). `commands/` is legacy.
- Source: https://code.claude.com/docs/en/plugins

## 3. Subagents

- Locations: `~/.claude/agents/<name>.md`, `.claude/agents/<name>.md`, `<plugin>/agents/<name>.md`.
- Frontmatter: `description`, `tools`, `model`, `memory` (per-agent auto memory).
- **No enable/disable toggle** beyond plugin install/file removal/managed policy.
- Source: https://code.claude.com/docs/en/sub-agents

## 4. Hooks

- Events include: `PreToolUse`, `PostToolUse`, `ConfigChange`, `InstructionsLoaded`, HTTP hook targets.
- Defined in: settings files (`hooks` object), plugin `hooks/hooks.json`. NOT in skill/agent frontmatter.
- Matchers: tool-name patterns (`"Write|Edit"`), matcher objects with `when`.
- **Read once at launch** (settings) / plugin load. Editing hooks ⇒ **new session required** (no live reload).
- Security: `allowedHttpHookUrls` allowlist, workspace-trust gate, `hooks.disallowAllHooks`, `allowManagedHooksOnly`.
- Source: https://code.claude.com/docs/en/hooks

## 5. Plugins

Structure:
```
my-plugin/
├── .claude-plugin/plugin.json   # name (namespace), description, version…
├── skills/<name>/SKILL.md
├── agents/<name>.md
├── commands/<name>.md           # legacy
├── hooks/hooks.json
├── .mcp.json                    # plugin-scoped MCP
├── .lsp.json
├── monitors/monitors.json
├── bin/                         # added to Bash PATH
├── settings.json                # plugin defaults (limited keys)
└── README.md
```

- Marketplace: `marketplace.json` with `plugins[]`; self-host via `claude plugin marketplace add file:///path` or git repo (private OK).
- Install/update: `claude plugin install|update`, `claude plugin validate`.
- **Per-project enable/disable: `enabledPlugins` in `.claude/settings.json` / `settings.local.json`.**
- Source: https://code.claude.com/docs/en/plugins-reference

## 6. Output styles & statusline

- Both are settings keys (`outputStyle`, `statusLine`) + `/statusline`, `/config` UI. **No separate config file locations.**
- Plugins can provide `subagentStatusLine`.

## 7. MCP servers

- User scope: `~/.claude.json` (global + per-project-path local entries). Project: `.mcp.json` (shared, trust-gated on first run).
- Restrictions: `allowedMcpServers`, `deniedMcpServers`, `allowManagedMcpServersOnly`, managed `managed-mcp.json`.
- Source: https://code.claude.com/docs/en/mcp

## 8. When changes take effect

| Surface | Live reload? |
|---|---|
| settings keys (most) | yes, watched |
| model / outputStyle | no (`/model`, `/clear`) |
| CLAUDE.md | root at startup; subdir rules on-demand |
| hooks | **no — new session** |
| skills / plugins | `/reload-plugins` |
| MCP servers | **no — new session** |

## 9. CLAUDE.md & memory

- Load order: managed policy → `~/.claude/CLAUDE.md` → project `./CLAUDE.md`, `./.claude/CLAUDE.md`, `./.claude/rules/*.md` → `./CLAUDE.local.md`.
- `.claude/rules/*.md` support `paths:` frontmatter (path-scoped, on-demand; v2.1.198+).
- `@import` syntax: relative to containing file, max 4 hops, skipped inside backticks.
- `claudeMdExcludes` (v2.1.211+). Managed CLAUDE.md cannot be excluded.
- Auto memory: `~/.claude/projects/<project>/memory/` — `MEMORY.md` (first 200 lines / 25KB at startup) + topic files on-demand. `/memory`, `autoMemoryEnabled`.
- Debug: `/context`, `/doctor`.
- Source: https://code.claude.com/docs/en/memory

## 10. Agent SDK (for the app's AI jobs)

- `npm install @anthropic-ai/claude-agent-sdk` — `query()`, `startup()` (pre-warm), `tool()`, `createSdkMcpServer()`.
- Options: `model`, `maxTurns`, `permissionMode`, `tools`, `mcpServers`, `settings`, `persistSession`, `resume`, `maxBudgetUsd`.
- Structured output: `outputFormat: { type: "json_schema", schema }`.
- CLI headless: `claude -p` / `--output-format json`.
- Source: https://code.claude.com/docs/en/agent-sdk/typescript

## 11. Native management surface (and gaps the app fills)

In-session: `/config`, `/status`, `/doctor`, `/memory`, `/context`, `/plugin`, `/reload-plugins`, `/model`, `/effort`, `/help`.
CLI: `claude plugin …`, `claude mcp …`, `claude agents --json`, `claude doctor`, `claude project purge`.

**Does NOT exist natively (app must build):**
- Per-skill and per-hook enable/disable
- Marketplace browser UI
- Settings merge/precedence inspector ("effective config" view)
- hooks.json / .mcp.json validation + editors
- Config dry-run / what-if preview
- Live hook reload (fundamental limit — app must surface "needs new session")

## 12. Version gating (verify against installed version)

- `/config key=value` v2.1.181+ · `claudeMdExcludes` v2.1.211+ · `.claude/rules` paths v2.1.198+ · `MEMORY.md` limits v2.1.210+ · `--plugin-dir .zip` v2.1.128+ · plugin settings.json (limited keys) recent.

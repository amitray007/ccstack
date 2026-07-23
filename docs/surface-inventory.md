# Surface inventory — Claude Code configuration ccstack understands

> Reconciled 2026-07-23 against the implementation. This is the compact coverage checklist;
> [`completion-review.md`](completion-review.md) records management depth and remaining gaps.
> Format details and version evidence live under [`formats/`](formats/README.md).

## 1. Local configuration map

### Project scope

| Path or source | Ownership | ccstack status |
|---|---|---|
| `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` | Human-authored | Built: Memory |
| `.claude/rules/**/*.md` | Human-authored | Built: Memory |
| `.claude/skills/<name>/SKILL.md` | Human-authored | Built: Skills |
| `.claude/commands/**/*.md` | Human-authored | Built: Commands |
| `.claude/agents/**/*.md` | Human-authored | Built: Agents |
| `.claude/workflows/**/*.js` | Human-authored executable config | Built: Workflows; only direct `.js` files are loadable/editable |
| `.mcp.json` | Human-authored | Built: MCP |
| `.claude/settings.json`, `.claude/settings.local.json` | Human-authored | Built: Settings and dedicated pages |
| `.claude/output-styles/` | Human-authored | Built: Output styles |
| `.claude/keybindings.json` | Human-authored | Built: Theme & keys |
| `.worktreeinclude` | Human-authored | Built: Worktrees |
| `.claude/agent-memory/<agent>/` | Claude-authored runtime | Gap: display-only viewer |
| `.claude/worktrees/` | Claude/Git runtime | Inventory only; never written |

### User scope

| Path or source | Ownership | ccstack status |
|---|---|---|
| Config root selected by `--claude-dir` / environment / default | User-owned | Built |
| `CLAUDE.md`, `rules/`, `skills/`, `commands/`, `agents/`, `workflows/` | Human-authored | Built |
| `settings.json` | Human-authored | Built |
| `output-styles/`, `themes/`, `keybindings.json` | Human-authored | Built |
| Plugin declarations, registry, and caches | Mixed config/runtime | Built through Plugins and Marketplaces |
| `projects/<encoded>/memory/` | Claude-authored runtime | Built display-only: Memory |
| `~/.claude.json` | Claude/runtime-owned, credential-bearing | Read-only by decision D3 |
| Transcripts and session workflow copies | Claude-authored runtime | Intentionally out of the management UI |

> A theme definition is user-level only. Project keybindings are supported where Claude Code
> accepts them, but project theme creation is not invented.

## 2. Sidebar surfaces

| Group | Surface | Status |
|---|---|---|
| Capabilities | Skills | Built |
|  | Plugins | Built |
|  | Commands | Built |
|  | Agents | Built; create/delete gap |
|  | Workflows | Built; plugin/runtime/diagnostic sources remain read-only |
| Connections | MCP | Built |
|  | LSP | Built |
|  | Monitors | Built |
|  | Channels | Built |
| Behaviour | Hooks | Built |
|  | Permissions | Built |
|  | Memory | Built; agent-memory/import gaps |
|  | Model | Built for configured state |
| Appearance | Output styles | Built |
|  | Statusline | Built |
|  | Theme & keys | Built |
| System | Settings | Built |
|  | Marketplaces | Built for declarations/inventory |
|  | Worktrees | Built for config/inventory |

Managed policy is not a sidebar destination. Its values remain read-only inputs with locked
provenance on the surfaces they affect.

## 3. Control-tier verdicts

The tier belongs in the core type model because treating Claude-owned state as editable is a
data-loss bug.

| Tier | Surfaces |
|---|---|
| **Editable config** | Skills, commands, agents, saved workflows, settings, hooks, project MCP, output styles, statusline, themes, keybindings, plugin-authored LSP/monitors/channels, marketplace declarations, worktree config |
| **Read-only policy/runtime** | Managed settings, plugin caches, `~/.claude.json`, agent memory, auto memory, transcripts, session workflow copies, runtime worktrees |
| **Out of scope** | Cloud routines, desktop scheduled-task mutations, session `/loop` crons, live-session dashboards |

## 4. Coverage gaps that still matter

1. Owned copies for plugin skills/commands.
2. A guided sandbox safety editor beyond generic JSON.
3. Nested ancestor-scope resolution and remediation actions for detected drift.
4. External-import approval state and effective-memory assembly.
5. Main-bundle splitting and a final responsive regression pass.

Everything else in [`future-scope.md`](future-scope.md) is optional expansion or deliberately
blocked by Claude Code behavior.

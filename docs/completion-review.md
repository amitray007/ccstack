# Completion review

> Audited 2026-07-24 against the server routes, core modules, web screens, and tests. The
> installed Claude Code version at audit time was 2.1.218; this review records that context but
> does not re-verify every format claim against that release. This is the current answer to
> "what is built?".
> The format and knowledge documents remain the detailed behavioral reference; older planning
> and research snapshots are intentionally historical.

## Product boundary

ccstack is complete as a local-first Claude Code **configuration control surface**. It is not a
live session dashboard, a replacement runtime, or a direct editor for Claude-owned state. Global
and project scopes remain separate, all supported writes are reviewed before apply, and
credential-bearing runtime files such as `~/.claude.json` remain read-only.

Managed policy no longer has a sidebar destination. Policy values still participate in effective
configuration and provenance, but ccstack does not offer a redundant page for a surface it cannot
edit.

## Current surface matrix

| Surface | Current management level | Deliberate boundary or remaining gap |
|---|---|---|
| Skills | Full inventory, per-item and source state, create/edit/rename/delete, Markdown view, reviewed plugin-owned copies | Plugin caches remain immutable; owned copies deliberately diverge until reset |
| Plugins | Scoped enablement, dependency closure, install/update/uninstall, exact component drill-through, owned-copy creation | Plugin caches and running sessions remain Claude-owned |
| Commands | Full inventory, per-item and source state, create/edit/delete, Markdown view, file-backed and inline plugin-owned copies | Plugin commands still follow whole-plugin enablement until copied |
| Agents | Inventory, collision diagnostics, state controls, reviewed create/edit/rename/delete | Rename reports references but does not guess rewrites; plugin agents follow whole-plugin state |
| Workflows | Recursive inventory, metadata parsing, JavaScript highlighting, reviewed create/edit/delete | Plugin, nested, near-miss, symlink, and runtime sources remain read-only; changes need a new session |
| MCP | Global/project inventory and reviewed add/edit/remove/state management | Connection checks are never started automatically; changes require a new session |
| LSP | Inventory, health diagnostics, plugin enablement, reviewed custom-plugin authoring | Lifecycle after authoring is managed through Plugins |
| Monitors | Inventory, validation, plugin enablement, reviewed custom-plugin authoring/editing | Runtime processes are not started or stopped by ccstack |
| Channels | Inventory, MCP binding/policy diagnostics, enablement, reviewed authoring/editing | Lifecycle after authoring is managed through Plugins |
| Hooks | Effective inventory plus reviewed settings-hook add/edit/remove and whole-scope disable | Plugin hooks remain plugin-owned and require reload |
| Permissions | Rule, mode, and trust inventory with reviewed scoped changes | A focused implicit Bash-read band and fuller policy locks remain possible refinements |
| Memory | Human-authored instruction CRUD, per-file source/resolved imports, rendered Markdown, auto/agent memory inventory, and directory-specific effective assembly with read-only import approval state | Import approval remains deliberately read-only because it lives in `~/.claude.json` |
| Model | Effective configured values, provenance, and reviewed scoped changes | Running-session model cannot be inferred from settings alone |
| Output styles | Scoped inventory, rendered Markdown, and reviewed CRUD | Plugin-owned files remain immutable |
| Statusline | Main/subagent configuration inventory and reviewed scoped changes | ccstack does not execute untrusted statusline commands as a preview |
| Theme & keys | Theme inventory/content management and keybinding validation/editing | Themes are global-only because Claude Code has no project theme location |
| Settings | Catalog, source provenance, hidden-value redaction, generic reviewed JSON changes, guided sandbox safety editor | Sandbox runtime enforcement is not probed; ccstack reviews configuration, not live isolation |
| Marketplaces | Declaration/registry inventory, drift findings, reviewed declaration CRUD | Runtime register/update/unregister actions still belong to the Claude CLI |
| Worktrees | Runtime inventory, `.worktreeinclude`, settings, diagnostics, reviewed config changes | Runtime worktree create/remove is intentionally left to Git/Claude |

## Completion status

No configuration-management completion blockers remain. The final responsive regression covered
all 19 screens, representative resized detail panels, and every creation dialog. Narrow row grids
now reserve their complete 44 px touch targets instead of letting invisible hit areas overlap
neighboring state or description columns.

Analytics, transcript mining, AI curation, light theme, multi-machine sync, and a command palette
remain optional product expansion rather than completion blockers.

## Explicit non-goals

- A dedicated managed-policy page. Policy remains read-only provenance, not a sidebar object.
- Direct writes to `~/.claude.json`.
- Live-session monitoring, cloud routines, desktop scheduled-task management, or session cron
  control.
- Starting MCP, monitor, channel, LSP, statusline, or workflow processes merely to inspect them.
- Editing third-party plugin cache files in place.

## Documentation status

The original implementation plan, handoff, scorecards, bug reports, and research critiques are
historical records. They should not be used as current build status. This review, the build-status
section in each `docs/knowledge/` page, and the current source tree are authoritative.

## Validation at audit time

- 523 tests passed across 68 files.
- TypeScript typechecking and ESLint passed.
- The production web/server build passed.
- All 69 Markdown files passed the local-link check.
- Live browser inspection confirmed the 19-item sidebar renders without Policy and produced no
  console warnings or errors.
- Live Global preview and disposable-project apply verified the guided sandbox flow, Project/Local
  source switching, resolved paths, exact JSON view, common credential declarations, and the
  unsandboxed-retry permission checkpoint. No Global change was applied.
- Live Global and disposable-project inspection verified effective-memory assembly, nested-directory
  selection, ordered provenance, conditional-rule separation, and read-only approval reporting.
- Live 1206×937 browser inspection found no document or main-pane horizontal overflow on any of the
  19 screens. Skills, Plugins, Commands, Agents, MCP, and LSP detail panels held a 646 px main pane
  beside a 320 px panel without overflow. All 15 creation dialogs stayed inside the viewport with
  matched scroll/client widths. The 700 px and 460 px row contracts were statically audited and
  corrected to reserve 44 px touch columns.

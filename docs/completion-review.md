# Completion review

> Audited 2026-07-23 against the server routes, core modules, web screens, and tests. The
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
| Skills | Full inventory, per-item and source state, create/edit/rename/delete, Markdown view | Plugin cache is immutable; managed-copy editing remains future work |
| Plugins | Scoped enablement, dependency closure, install/update/uninstall, ownership summary | Component counts do not yet drill through to owning pages |
| Commands | Full inventory, per-item and source state, create/edit/delete, Markdown view | Plugin commands follow whole-plugin state and are read-only |
| Agents | Inventory, collision diagnostics, state controls, editing | Create and delete are not implemented; plugin agents follow whole-plugin state |
| Workflows | Recursive inventory, metadata parsing, JavaScript highlighting, nested/invalid warnings | Source is intentionally read-only in the current screen; no create/edit/delete |
| MCP | Global/project inventory and reviewed add/edit/remove/state management | Connection checks are never started automatically; changes require a new session |
| LSP | Inventory, health diagnostics, plugin enablement, reviewed custom-plugin authoring | Lifecycle after authoring is managed through Plugins |
| Monitors | Inventory, validation, plugin enablement, reviewed custom-plugin authoring/editing | Runtime processes are not started or stopped by ccstack |
| Channels | Inventory, MCP binding/policy diagnostics, enablement, reviewed authoring/editing | Lifecycle after authoring is managed through Plugins |
| Hooks | Effective inventory plus reviewed settings-hook add/edit/remove and whole-scope disable | Plugin hooks remain plugin-owned and require reload |
| Permissions | Rule, mode, and trust inventory with reviewed scoped changes | A focused implicit Bash-read band and fuller policy locks remain possible refinements |
| Memory | Human-authored instruction inventory and CRUD, rendered Markdown, auto-memory viewer | Agent memory and recursive `@import` expansion are not implemented |
| Model | Effective configured values, provenance, and reviewed scoped changes | Running-session model cannot be inferred from settings alone |
| Output styles | Scoped inventory, rendered Markdown, and reviewed CRUD | Plugin-owned files remain immutable |
| Statusline | Main/subagent configuration inventory and reviewed scoped changes | ccstack does not execute untrusted statusline commands as a preview |
| Theme & keys | Theme inventory/content management and keybinding validation/editing | Themes are global-only because Claude Code has no project theme location |
| Settings | Catalog, source provenance, hidden-value redaction, generic reviewed JSON changes | Security-sensitive sandbox configuration has no specialized guided editor |
| Marketplaces | Declaration/registry inventory, drift findings, reviewed declaration CRUD | Runtime register/update/unregister actions still belong to the Claude CLI |
| Worktrees | Runtime inventory, `.worktreeinclude`, settings, diagnostics, reviewed config changes | Runtime worktree create/remove is intentionally left to Git/Claude |

## Important follow-up work

These are the meaningful gaps discovered by the completion audit, in priority order:

1. **Finish the file-backed management pattern.** Add workflow create/edit/delete, agent
   create/delete, and a read-only agent-memory viewer. These are the only current sidebar-adjacent
   surfaces that do not match the otherwise consistent inventory/manage pattern.
2. **Complete plugin ownership navigation.** Expand plugin component counts, route each component
   to its owning surface, then add reviewed ccstack-owned copies for plugin skills and commands.
   The prerequisites recorded in FS-12 and FS-13 now exist.
3. **Give sandbox settings a safety-specific editor.** Generic JSON editing works, but it cannot
   explain permission-derived widening, resolved filesystem paths, unsandboxed escape hatches, or
   credential exposure as clearly as this security-sensitive object warrants.
4. **Handle deeper scope and drift cases.** Walk nested ancestor scopes and add remediation
   actions for stale plugin keys and name collisions. Detection already exists for the major
   collision/orphan cases.
5. **Finish memory semantics.** Expand recursive `@import` references with cycle/depth handling and
   expose agent memory as Claude-owned, display-only data.
6. **Split the main web bundle when the next feature lands.** The production build succeeds, but
   Vite currently warns about the 504.42 kB minified entry chunk. This is not a functional blocker;
   it is the next clear performance-maintenance task.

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

- 459 tests passed across 58 files.
- TypeScript typechecking and ESLint passed.
- The production web/server build passed.
- All 69 Markdown files passed the local-link check.
- Live browser inspection confirmed the 19-item sidebar renders without Policy and produced no
  console warnings or errors.

# ccstack — current handover

> Reconciled 2026-07-23. The original pre-build handover was retired because it claimed no code
> existed. Use [`completion-review.md`](completion-review.md) for the current product audit and
> [`future-scope.md`](future-scope.md) for deliberately deferred work.

## What this is

ccstack is a local-first Bun/Hono/React control surface for Claude Code configuration. It keeps
Global and Project views separate, treats Claude Code's own files and CLI registries as truth,
shows provenance and effect timing, and reviews supported mutations as diffs before applying them.

The app manages 19 sidebar surfaces:

- Skills, Plugins, Commands, Agents, Workflows
- MCP, LSP, Monitors, Channels
- Hooks, Permissions, Memory, Model
- Output styles, Statusline, Theme & keys
- Settings, Marketplaces, Worktrees

Managed policy is intentionally not a sidebar destination. Policy values remain read-only inputs
and appear as locked provenance where they affect another surface.

## Read first

1. [`completion-review.md`](completion-review.md) — current implementation matrix and important
   gaps.
2. [`future-scope.md`](future-scope.md) — sequenced, blocked, speculative, and rejected work.
3. [`spec.md`](spec.md) and [`decisions.md`](decisions.md) — product and safety contract.
4. [`../DESIGN.md`](../DESIGN.md) — active design rules and tokens.
5. [`knowledge/README.md`](knowledge/README.md) and [`formats/README.md`](formats/README.md) —
   user-facing behavior and dense format references.

The original frozen [`plan.md`](plan.md), request scorecard, research critiques, and bug reports
are historical records, not current build status.

## Non-negotiable safety rules

- Never write `~/.claude.json`; it contains runtime state and credentials.
- Enforce Editable / Read-only policy / Claude-owned runtime tiers in core types.
- Never resolve the config root ad hoc; thread the selected `ConfigRoot`.
- Preserve provenance and scope when presenting effective values.
- Preview every supported mutation before apply and preserve unrelated bytes.
- Never mutate third-party plugin caches in place.
- Never start configured subprocesses merely to inspect them.

## Completion status

The configuration-management product has no remaining completion blockers. Optional product
expansion is listed below and in [`future-scope.md`](future-scope.md).

Reviewed owned copies now cover file-backed plugin skills, file-backed commands, and manifest-inline
commands. Every screen is production-lazy-loaded; the minified entry chunk is 275.42 kB rather than
the previous 531.74 kB. Settings now includes a guided, scope-aware Bash sandbox editor with
permission-derived effects, resolved path previews, credential hardening, and reviewed escape
checkpoint rules. Stale plugin opinions have scoped removal, and agents now have a reviewed rename
flow with collision revalidation and reference warnings. Generic ancestor-settings merging was
closed as an incorrect model: current Claude Code only loads project settings from cwd.
Memory now assembles an ordered, directory-specific effective view with exclusions, conditional
rules, comment/frontmatter processing, the auto-memory startup cut, and read-only external-import
approval state from `~/.claude.json`.
The final responsive pass covered all 19 screens, representative detail panels, all creation
dialogs, and the narrow table contracts. Phone-width grids now reserve full 44 px state/action
targets so invisible hit areas cannot collide with adjacent content.

Analytics, transcript mining, AI curation, light theme, sync, and a command palette are optional
expansion. Policy UI, direct `~/.claude.json` writes, live-session dashboards, cloud routines,
scheduled-task mutation, and session cron control are explicit non-goals.

## Run and verify

```bash
bun install
bun run dev
```

```bash
bun test
bun run typecheck
bun run lint
bun run build
```

Use `CLAUDE_CONFIG_DIR` with a fixture when testing mutations. Global configuration must remain
read-only during exploratory QA; the dedicated disposable project may be used for write tests.

# claude-stack — Product Spec

> Consolidated from the 2026-07-20 brainstorming session. Companion docs in this folder:
> `design-guidelines.md` (approved design system — becomes DESIGN.md in the app repo),
> `cc-surface-facts.md` (verified Claude Code configuration surface, with doc URLs).
> Status: awaiting owner review → then implementation plan (plan-freeze → foundation →
> fan-out, per global operating manual).

## 1. North star

A local-first web app that is the single **control surface** for everything Claude Code
reads — skills, agents, MCP servers, hooks, plugins, settings, CLAUDE.md/memory — across
global (`~/.claude`) and every project (`.claude/`). Priorities in order:

1. **Control** — toggle/enable/disable anything, per scope, fast and unambiguous.
2. **Visibility** — what exists, what's active in a given directory, which value wins.
3. **Editing** — quick-edit panel + full editor; frontmatter as forms, files as truth.
4. **Rollout/drift** — apply a curated baseline from a truth repo; see deviation.
5. *(later)* **Analytics** — usage mined from session transcripts.
6. *(later)* **AI curation** — Agent-SDK jobs proposing keep/merge/kill and drafts.

Explicitly out: live-session awareness dashboards. The app is a frontend over Claude
Code's own primitives — bypassing it never breaks anything.

## 2. Delivery model

- `claude-stack` CLI (bin in the truth repo, on PATH). Running it: starts the Bun server
  (stable port, single instance, localhost-only) and opens the browser.
- Run inside a project → app opens scoped to that project (its effective config, toggles,
  drift). Run anywhere else → global scope. Scope always switchable in-app.

## 3. Architecture

**Truth repo + materializer + derived index.** One git repo — `~/code/projects/ccstack`
(project name **ccstack**; product/wordmark stays "claude-stack" unless renamed):

```
~/code/projects/ccstack
├── plugins/            # personal plugins grouped by purpose (skills/agents/hooks/commands)
├── marketplace.json    # self-hosted marketplace → `claude plugin marketplace add file:///…`
├── settings/
│   ├── global.json     # source for ~/.claude/settings.json
│   └── baselines/      # per-project-type expected config
├── app/
│   ├── server/         # Bun + Hono: routes / core / index / ai
│   └── web/            # Vite + React + TS + Tailwind
└── DESIGN.md           # from design-guidelines.md
```

Components:
- **Scanner + effective-config engine** — walks all live locations (managed → CLI → local
  → project → user precedence, array-merge semantics), computes "what a session in
  directory X actually gets", detects shadowing/overlaps/dead references. This is the
  merge inspector that doesn't exist natively.
- **Materializer** — applies truth → live (`~/.claude/*`, project `.claude/*`,
  `enabledPlugins`). Every apply is **dry-run first**: exact file diffs (the "Errata"
  screen), terraform-plan style. Desired-vs-live diff is the app's central object.
- **Watcher** — chokidar on live locations; UI always reflects reality, including edits
  made outside the app.
- **Derived SQLite index** (bun:sqlite) — rebuildable cache for scan results now;
  transcript-mining analytics later. Never a source of truth.
- **AI jobs** (later) — `@anthropic-ai/claude-agent-sdk`, headless; outputs are proposals
  requiring explicit approval, never auto-applied.

## 4. Control mechanics per surface (honest, from verified docs)

| Surface | Toggle mechanism | Takes effect |
|---|---|---|
| Plugin (whole) | `enabledPlugins` in project/user settings | /reload-plugins |
| Skill (personal) | app moves dir to `skills-disabled/` (no native per-skill toggle) | /reload-plugins |
| Skill (inside foreign plugin) | not natively possible — offer **Adopt into truth repo** (fork into own plugin) or disable whole plugin | /reload-plugins |
| Agent | file move (same model as skills) | /reload-plugins |
| Hook | edit `hooks` in settings / plugin hooks.json | **new session** |
| MCP server | `.mcp.json` / `~/.claude.json` entries; allow/deny lists | **new session** |
| Settings keys | settings file writes at chosen scope | mostly live |
| CLAUDE.md / rules | file edits; `.claude/rules/*.md` with `paths:` | startup / on-demand |

The UI shows effect-status on every mutating control (quiet chip; amber only when a
restart is pending). Per-scope toggling is first-class in the detail panel.

## 5. Safety model

- Truth repo is git-versioned; every materialize is preceded by a dry-run diff the user
  approves; undo = git revert, rendered in-app.
- Before first adoption of any live file: automatic backup commit of current live state.
- The app writes only config files — never runtime dirs (transcripts, caches, projects/).
- Foreign/unmanaged items (existing gstack dump, third-party plugins) are shown as
  "unmanaged" with explicit adopt/disable/ignore paths; nothing is changed silently.

## 6. Design system

`design-guidelines.md` is locked (owner-approved 2026-07-20): dark-first Vercel-style
monochrome, Geist Sans/Mono, Geist-band neutral tokens, borders-over-shadows, compact
left nav + list→detail with the 400px quick-edit panel pattern, keyboard-first (⌘K,
j/k, space-to-toggle), no accent hue (focus ring + diff/status colors only), motion
per Emil/Linear rules. Renders validated: `render-skills.html`.

## 7. Stack

Bun + Hono (server, serves built web app), Vite + React + TS + Tailwind, TanStack
Query/Router, CodeMirror 6 (markdown/YAML/JSON), bun:sqlite, chokidar, simple-git (or
plain git CLI), @anthropic-ai/claude-agent-sdk (later phases). Single process; `bun dev`
for development.

## 8. Verification

- Scanner/merger: golden-fixture tests against a synthetic `~/.claude` + projects tree
  (precedence, array merge, shadowing cases).
- Materializer: fixture round-trips — dry-run diff must equal applied change; apply is
  idempotent.
- UI flows: browser assertions via the browse daemon (toggle → file change → row state).
- Every unit in the plan ships with its own acceptance check (operating-manual rule).

## 9. Build-order principles (for the plan)

1. Foundation solo: repo scaffold, token stylesheet from DESIGN.md, scanner +
   effective-config engine + INTERFACES.md. Stable interfaces before fan-out.
2. Control surfaces before visual polish: Skills list+panel → Plugins/enabledPlugins →
   Settings → MCP → Hooks → Memory.
3. Truth repo + materializer + Errata diff/apply after read-paths are proven.
4. Analytics and AI curation land last, behind the proven index.

## 10. Open items (deliberately deferred)

- Sub-skill granularity for foreign plugins beyond adopt/disable (upstream limitation).
- Light-theme fine-tuning (tokens defined; validate after dark ships).
- Command palette scope of actions (design during build under guidelines).
- Multi-machine sync of the truth repo (it's git; process question, not build blocker).

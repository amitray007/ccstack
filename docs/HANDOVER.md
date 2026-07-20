# ccstack — Session Handover

> For the agent starting the build in a fresh session. This project was scoped and
> designed in a discussions-workspace session on 2026-07-20 (workspace
> `~/code/discussions`, discussion folder `claude-code-config-manager/`, session
> `5c1b0c1b-0ad9-46fb-859e-f7116b4b5d8e` — full transcript in
> `~/.claude/projects/-Users-maverick-code-discussions/` if you need decision archaeology).
> **Status: design DONE and locked · formats research PENDING · no code yet.**

## What this is

**claude-stack** (repo/project name: `ccstack`) — a local-first web app that is the
single control surface for the owner's Claude Code configuration: skills, agents, MCP
servers, hooks, plugins, settings, CLAUDE.md/memory, across global (`~/.claude`) and
per-project (`.claude/`) scopes. A `claude-stack` CLI starts a Bun server and opens
localhost; run inside a project → opens scoped to that project. The app is a frontend
over Claude Code's own primitives — bypassing it must never break anything.

## Read these first, in order

1. `docs/spec.md` — product spec: north star, architecture, control mechanics, safety,
   stack, build-order principles. The contract for what gets built.
2. `docs/design-guidelines.md` — the LOCKED design system (rules + tokens + patterns).
   Becomes `DESIGN.md` at repo root when the app scaffold lands.
3. `docs/render-skills.html` — approved high-fidelity render (open in a browser). This
   is the visual ground truth: dark monochrome, left nav + list + 400px quick-edit panel.
4. `docs/cc-surface-facts.md` — verified Claude Code config-surface summary with doc
   URLs. It is an INDEX, not full schemas — see "Pending research" below.
5. `~/code/projects/stack/AGENTS.md` — the owner's cross-project stack knowledge base;
   follow its defaults for anything spec.md doesn't already pin.
6. The owner's global `~/.claude/CLAUDE.md` — operating manual (plan-freeze → foundation
   solo → fan-out with worktrees; every unit gets its own acceptance check; never commit
   to main; verified-working > compiles).

## Locked decisions (do not relitigate)

- **Architecture:** truth repo + materializer + derived index. This repo doubles as the
  truth repo (`plugins/`, `marketplace.json`, `settings/`, `app/`). Every apply is
  dry-run-diff first (terraform-plan style, the "Errata" screen); desired-vs-live diff
  is the app's central object. SQLite (bun:sqlite) is a rebuildable cache, never truth.
- **Stack:** Bun + Hono server (serves built frontend), Vite + React + TS + Tailwind,
  TanStack Query/Router, CodeMirror 6, chokidar watcher, git for all versioning/undo.
  Agent SDK (`@anthropic-ai/claude-agent-sdk`) only in later AI-curation phases.
- **Delivery:** `claude-stack` CLI → single localhost server instance → browser. cwd
  determines initial scope.
- **Priorities (owner-stated):** control first (toggles/enable/disable per scope), then
  visibility (effective config, provenance), then editing, then rollout/drift.
  **Analytics and AI curation are deferred** — do not let them shape early layout/code.
- **No v1/v2 framing.** One north star; the plan orders work toward it.
- **Design system is LOCKED** (owner approval on the real render): dark-first Vercel-style
  monochrome, Geist Sans/Mono, Geist-band neutral tokens, borders-over-shadows, 1px/0.5px
  hairlines, radii 6/8/12, compact 240px left nav with pinned scope selector + wordmark
  ("cs" mark + claude-stack), list→detail (36px rows) with 400px quick-edit right panel
  (per-scope toggles → frontmatter-as-form → file utilities → content peek → sticky
  Save/effect-status footer), keyboard-first (⌘K, j/k, space toggle), NO accent hue
  (focus ring #0070F3 + diff/status green/red/amber only), motion per Emil Kowalski/Linear
  rules (no animation on high-frequency actions, ≤300ms, transform/opacity only).
- **Honest constraints to surface in UI, never hide:** hooks and MCP config changes need
  a NEW session; skills/plugins need `/reload-plugins`; there is NO native per-skill
  toggle (personal skills → move to `skills-disabled/`; skills inside foreign plugins →
  "Adopt into truth repo" or disable the whole plugin). Effect-status chip on every
  mutating control.

## Owner's design taste — hard-won this session, violate at your peril

- Rejects decorative/conceptual theming (paper textures, notebook metaphors, borrowed
  skins) and low-fidelity mockups as AI slop. Two full concepts were discarded to learn this.
- Method that finally worked: research real design systems (Apple HIG, Linear production
  tokens, Vercel Geist, Notion) → write the rules/tokens BEFORE pixels → render one
  full-fidelity screen in real HTML → iterate on the render.
- **Verify every render yourself via headless-browser screenshot before showing it.**
- Layouts must be obvious over clever; conventional excellence over novelty.

## Pending work, in order

### 1. Formats research (NEXT STEP — owner explicitly wants this before building)

`cc-surface-facts.md` is summary-level. The build needs exact, validated formats for
every surface Claude Code supports. Produce `docs/formats/<surface>.md` reference files,
each with: full schema/field reference, at least one REAL example harvested from this
machine (`~/.claude/` is a rich live corpus — 50+ skills, 5 plugin marketplaces, hooks,
`.mcp.json`s), version caveats, and how the app must read/write it safely. Cover:

- `SKILL.md` frontmatter (all fields incl. `disable-model-invocation`, `tools`, `model`,
  `$ARGUMENTS`) and skill directory layout; command/skill unification.
- Agents `*.md` frontmatter (tools, model, memory).
- Plugin structure: `.claude-plugin/plugin.json` full schema, `skills/agents/commands/
  hooks/bin/.mcp.json/.lsp.json/monitors/settings.json` inside plugins.
- `marketplace.json` schema + self-hosting via `file:///` + `claude plugin` CLI flows
  (install/update/validate) + `enabledPlugins` semantics across settings scopes.
- `settings.json` FULL key reference (schema: https://json.schemastore.org/claude-code-settings.json),
  precedence chain incl. managed paths + `managed-settings.d/`, array-merge semantics,
  which keys live-reload vs read-once.
- Hooks: full event list, matcher syntax, settings vs plugin `hooks/hooks.json`,
  security gates (`allowedHttpHookUrls`, `disallowAllHooks`), read-at-launch behavior.
- MCP: `.mcp.json` (project) vs `~/.claude.json` (user/local-per-project) shapes, scopes,
  trust gates, allow/deny settings keys.
- CLAUDE.md/memory: load order, `@import` rules, `.claude/rules/*.md` with `paths:`
  frontmatter, `CLAUDE.local.md`, auto-memory dirs (`~/.claude/projects/<enc>/memory/`),
  `claudeMdExcludes`.
- Session transcripts layout under `~/.claude/projects/` (needed later for analytics;
  document now while mapping the dir).
- Output styles / statusline settings keys; `claude` CLI subcommand inventory
  (`claude plugin`, `claude mcp`, `claude agents --json`, `/reload-plugins`, `/doctor`).

Method: official docs (map: https://code.claude.com/docs/en/claude_code_docs_map.md) +
inspect real local files + verify behaviors against the installed CLI (`claude --version`
first; several features are version-gated — see cc-surface-facts §12). Where docs and
reality disagree, reality wins and gets noted.

### 2. Implementation plan (`docs/plan.md`)

After research: frozen plan per the operating manual — numbered INDEPENDENT units, each
with its own acceptance check; foundation solo first (scaffold, token stylesheet from
design-guidelines, scanner + effective-config engine, INTERFACES.md); then fan-out
(one worktree + builder per unit); integrate serially. Build order principle from spec §9:
read paths → control surfaces (Skills → Plugins → Settings → MCP → Hooks → Memory) →
materializer/Errata → analytics/AI last.

### 3. Build

Per plan. Verification bar: scanner/merger golden-fixture tests, materializer dry-run ==
apply round-trips, browser-assertion flows for UI (browse daemon available on this
machine), every bugfix ships a regression test.

## Repo state at handover

- Branch `docs/spec-import` holds the docs (root commit; `main` is unborn — owner merges).
- Untracked `README.md` (stub) and empty `.gitignore` predate this handover — untouched.
- Owner git identity here: personal (`amitray007`); `gh` CLI is the right tool (repo is
  outside the direnv work-HOME zones).
- No app code exists. Nothing has been materialized into `~/.claude` — the live setup is
  untouched so far.

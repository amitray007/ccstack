# ccstack

A local-first web app that is the single control surface for Claude Code configuration —
skills, agents, MCP servers, hooks, plugins, settings, and memory — across global
(`~/.claude`) and per-project (`.claude/`) scopes.

The app is a frontend over Claude Code's own primitives. Bypassing it must never break
anything.

## Run it

```bash
bun install
bun run dev          # → http://localhost:5273   (API on :4317)
```

**Use `localhost`, not `127.0.0.1`** — Vite binds IPv6 `[::1]` only.

Point it at a fixture tree instead of your real config — this is what makes it safe to develop
against:

```bash
CLAUDE_CONFIG_DIR=./fixtures/golden-tree/user bun run dev
```

```bash
bun test          # 258 tests
bun run lint      # zero-tolerance
bun run typecheck
bun run build
```

## Where to start reading

| Doc | What it is |
|---|---|
| `docs/spec.md` | Product contract — north star, architecture, safety model |
| `docs/plan.md` | The frozen implementation plan. **§0's rules are acceptance criteria, not advice** |
| `docs/decisions.md` | D1–D11, newest first. Several are owner overrides of earlier conclusions |
| `docs/surface-inventory.md` | Every configurable surface, and its tier |
| `docs/formats/` | 29 reference docs (~15k lines) verified against the 2.1.215 binary |
| `docs/research/` | Design research behind the current UI |
| `docs/bugs/` | Filed defects with root cause and required regression tests |
| `INTERFACES.md` | The contract later units build against |
| `DESIGN.md` | The locked design system |

Renders (`docs/*.html`) are the visual ground truth. **`render-skills.html` is the full frame**;
`render-nav.html` and `render-skill-toggle.html` are component studies whose framing is a mockup
artifact, not the design.

## The rules that outrank convenience

From `plan.md` §0 — each came out of research and has a named source.

- **Never write `~/.claude.json`.** It holds OAuth credentials and verbatim prompt text, and
  live sessions rewrite it constantly. Read only; never back it up.
- **Tier is enforced in the type system.** A `RuntimeClaudeWritten` surface has no write path
  that compiles. A wrong tier is data loss, not a lint warning.
- **No module calls `homedir()`** outside the ConfigRoot resolver. Lint-enforced. This is what
  makes the whole app testable against fixtures.
- **Never present a computed value without provenance and mode.** `defaultMode: "auto"`
  silently drops wildcarded allow rules, so the effective view is parameterized by both.
- **Every mutation is dry-run first.** The diff is the product; apply is a second, explicit act.
- **Take the frame from `render-skills.html` only.**

## Built so far

Foundation (scanner, effective-config engine, ConfigRoot) · Skills read paths with source
sections and a keyboard layer · W1 dry-run/apply engine · the real `skillOverrides` toggle ·
skill CRUD · the in-sidebar editor.

## Open

- **Row density** — one-line vs two-line. Both rendered in `docs/render-row-compare.html`;
  needs a call, not more analysis.
- **`Enter` focus desync** — `docs/bugs/w5-enter-focus-desync.md`. Small, well-specified, and in
  the keyboard layer, which the design treats as the "feels pro" lever.
- Remaining read paths: Plugins, Settings, MCP, Hooks, Memory, Agents (`plan.md` §2).

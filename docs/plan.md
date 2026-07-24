# ccstack — implementation plan

> **FROZEN 2026-07-20.** Per the operating manual: no live-editing this document while builders
> run. If it turns out wrong, stop and re-plan rather than editing under running agents.
>
> Inputs: `spec.md` (product contract), `design-guidelines.md` (locked design system),
> **`render-skills.html` — the FULL-FRAME visual ground truth**, plus `render-skill-toggle.html`
> and `render-nav.html`, which are **component studies only**,
> `decisions.md` (D1–D5), `surface-inventory.md` (what exists, and its tier),
> `formats/*.md` (29 docs, ~14.6k lines of verified reference), `future-scope.md` (what is out).
>
> Verification bar, from the operating manual: **a unit is done when it is verified working,
> not when it compiles.** Every unit below carries its own acceptance check. Every bugfix ships
> a regression test.

---

## 0. The five rules that outrank convenience

These came out of research, each has a named source, and each is an **acceptance criterion**
rather than a guideline. A unit that violates one is not done.

| # | Rule | Why | Source |
|---|---|---|---|
| **R1** | **Never write `~/.claude.json`.** Read it; never back it up; never export it. | Holds OAuth credentials, machine ids, and **verbatim prompt text**; rewritten constantly by live sessions. | D3, `mcp.md` §6 |
| **R2** | **Tier is enforced in the type system, not the UI.** Every surface is `EditableConfig` \| `ReadOnlyPolicy` \| `RuntimeClaudeWritten`. Runtime surfaces have no write path that can compile. | A wrong tier is a data-loss bug, not a cosmetic one. | `surface-inventory.md` §2.2b |
| **R3** | **No module calls `homedir()`.** The config root is a `ConfigRoot` value threaded from startup. Enforced by lint. | D5. It is also what makes the app testable against fixtures. | D5, `merge-semantics-tests.md` §1 |
| **R4** | **Never present a computed value as fact without provenance and mode.** The effective view is parameterized by scope *and* permission mode. | `defaultMode: "auto"` silently drops wildcarded allow rules — the owner's own `Bash(python:*)` is inert today. | `permissions.md` §3.3 |
| **R5** | **Every mutation is dry-run first.** The diff is the product; apply is a second, explicit act. | Spec §5. Also the only defence against the dependency hazard (R-DEP below). | `spec.md` §5 |
| **R6** | **Take the frame from `render-skills.html` only.** The other renders are component studies; their framing (rounded cards, page padding, standalone rails) is a mockup artifact, not the design. | A builder copied `render-nav.html`'s card framing and the app read as a widget floating on a web page instead of application chrome. Cost a full review cycle. | this repo, 2026-07-20 |

**R-DEP — the dependency guard.** Claude Code refuses to disable a plugin another enabled plugin
depends on. That guard lives in the **CLI**; settings files have **no validator**. ccstack writes
settings directly, so **it bypasses the guard and must reimplement it** (`plugin-dependencies.md`
§4.3). Latent today (zero declared dependencies across 10 plugins) — which is exactly why it must
be built before it is needed.

---

## 1. Foundation — SOLO, no fan-out until this lands

One agent, one worktree. This unit *creates the interfaces everyone else builds against*, so it
cannot be parallelised. Time-box it; do not skip it.

### F1 · Scaffold + design tokens + CI
- Bun + Hono server, Vite + React + TS + Tailwind v4 web app, single process, `bun dev`.
- `DESIGN.md` from `design-guidelines.md`. Tokens become a Tailwind v4 **`@theme` block** —
  per the stack KB, no raw hex/px in component code, role tokens only.
- CI per `~/code/projects/stack/delivery/ci.md`: lint → typecheck → test → build, zero-tolerance.
- **Acceptance:** `bun dev` serves a page rendering the five nav groups from `render-nav.html`
  at the correct tokens; CI green on a PR; a deliberate raw-hex commit fails lint.

### F2 · `ConfigRoot` + scope resolution
- `ConfigRoot` value object: `--claude-dir` → `CCSTACK_CLAUDE_DIR` → `CLAUDE_CONFIG_DIR` → `~/.claude`.
- Scope list is a **sequence**, not a pair (D2) — first build populates two entries.
- Lint rule banning `homedir()` outside the resolver (**R3**).
- **Acceptance:** app run against a fixture tree shows only fixture data; the lint rule fails a
  deliberate `homedir()` call; the resolver returns identical results for the three env forms.

### F3 · Scanner + surface type model
- Discovery for every surface in `surface-inventory.md`, each typed with its **tier** (**R2**).
- Permissive parsing: unknown frontmatter keys preserved byte-faithfully; symlinks handled;
  missing frontmatter, CRLF, and block scalars all survive round-trip.
- **Acceptance:** golden-fixture test — scan a synthetic tree, assert every surface found with
  correct tier; a round-trip write of every fixture file is byte-identical; attempting to
  construct a write path for a `RuntimeClaudeWritten` surface is a **compile error**.

### F4 · Effective-config engine
- Precedence chain + per-key merge class from `settings.md` §2, using the **empirically pinned**
  rules (`merge-semantics-tests.md`): hooks union with composite dedup key **including `if`**;
  open maps deep-merge per key; arrays concat+dedupe; `sandbox.*` deep-merge.
- Output carries **provenance** (winning scope, using Claude Code's own vocabulary:
  `userSettings`/`projectSettings`/`localSettings`/`flagSettings`/`policySettings`) and is
  **mode-parameterized** (**R4**).
- **Acceptance:** golden fixtures covering precedence, array merge, shadowing, tri-state
  `enabledPlugins`, and auto-mode rule-dropping. **There is no CLI oracle** — fixtures are the
  only verification path, and the harness must *assert the fixture as well as the outcome*
  (`merge-semantics-tests.md` §2 method note).

### F5 · `INTERFACES.md`
- The contract every later unit imports: `ConfigRoot`, `Scope[]`, `Surface<Tier>`, `EffectiveValue<T>`
  with provenance, `Diff`, `EffectStatus`.
- **Acceptance:** F6+ units compile against it without modifying it.

> **GATE — do not fan out until F1–F5 are merged and green.**

---

## 2. Read paths — fan out (one worktree + one builder per unit)

Each unit: list + 400px detail panel + effect-status chip, read-only. No mutation yet.

| Unit | Surface | Acceptance check |
|---|---|---|
| **R1u** | Skills | Real skills listed with scope + source; binary enable/disable switches plus distinct 4-state icons/popovers rendered per `render-skill-toggle.html`. Plugin skills use the same controls through a reversible ccstack-managed personal shadow because native `skillOverrides` ignores plugin-sourced definitions; plugin cache content remains read-only. **Effect-status copy must read "applies live", NOT "/reload-plugins"** for individual skill state; whole-plugin enablement still needs `/reload-plugins`. |
| **R2u** | Plugins + marketplaces | 11 plugins, tri-state per scope, install-scope and enablement-scope as **separate columns**; the live orphan `frontend-design@claude-code-plugins` is surfaced |
| **R3u** | Settings | Full key reference with provenance per key; managed keys render **locked** |
| **R4u** | MCP | 4-state server status enum; trust state shown on the scope selector |
| **R5u** | Hooks | 30 events; union across scopes with per-entry provenance; dedup counts match `--debug hooks` |
| **R6u** | Memory | Effective stack for a directory, `@import` resolution, `paths:` rules |
| **R7u** | Agents + commands | Both listed; **duplicate-name detector** flags the 4 live collisions in `sample-workspace`, reporting ambiguity without guessing a winner |

**Cross-cutting acceptance for every read unit:** an empty surface renders as *"supported,
nothing here yet"* with a create affordance — never a blank panel (5 surfaces are empty on this
machine).

---

## 3. Write paths — serial integration, one at a time

Order matters: the dry-run engine precedes anything that mutates.

### W1 · Dry-run diff + apply (the "Errata" screen)
- Every mutation produces a file-level diff, approved before apply. Apply is idempotent.
- Atomic writes: same-dir temp + `rename()`, never cross-device.
- **Acceptance:** dry-run output **equals** the applied change for every fixture; re-apply is a
  no-op; a simulated crash mid-write leaves the original intact.

### W2 · Skills toggle (`skillOverrides`)
- Writes the settings key at the chosen scope. Not the directory move (that is FS-3).
- **Acceptance:** toggling in-app produces the same settings bytes as the native `/skills` TUI
  for each of the four states; effect-status reads **applies live**.

### W3 · Plugin enable/disable + **the dependency guard**
- Reverse-dependency graph from every `plugin.json` and marketplace entry, intersected with
  *effectively enabled* plugins at the current cwd.
- Pre-write checks from `plugin-dependencies.md` §4.3 — check 1 (reverse deps) is **blocking**.
- **Acceptance:** with a synthesized A→B fixture, disabling B is **blocked** with A named and a
  correct ordered closure offered; the "bundle" and "transitive enable writes `true`" warnings
  fire on their fixtures.

### W4 · Settings / hooks / MCP editing
- Forward-compatible writes: never drop keys ccstack does not understand; preserve key order and
  formatting (these files are in git — a reformat is a noisy team diff).
- MCP mutations route per `mcp.md` §6: project `.mcp.json` written directly; user/local servers
  via `claude mcp add|remove`; **never `~/.claude.json`** (**R1**).
- **Acceptance:** writing a file containing unknown keys preserves them byte-for-byte; a
  `~/.claude.json` write attempt is a compile error, not a runtime check.

---

## 4. Then

Truth repo + materializer (spec §3), then the surfaces in `surface-inventory.md` §2.2 not
covered above, ordered by how often they are actually touched. Analytics and AI curation stay
deferred (`future-scope.md` FS-4/FS-6) — and FS-4 notes the cheap path (`skillUsage` counters)
before any transcript mining.

---

## 5. Definition of done, per unit

1. Acceptance check passes, and the command to run it is in the PR body.
2. Golden fixtures cover the unit's merge/parse behaviour.
3. No rule in §0 violated.
4. Copy-paste test commands volunteered to the owner without being asked.
5. Branch `feat/*`, PR at the end of the unit, never committed to `main`.

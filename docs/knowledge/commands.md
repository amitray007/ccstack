# Commands

> Slash commands in the legacy single-file layout — same mechanism as skills · **Editable config** · **live**

A command is a legacy-layout skill: `.claude/commands/deploy.md` and `.claude/skills/deploy/SKILL.md`
both produce `/deploy`, **share one frontmatter parser and one loader**, and are dispatched by the
same Skill tool. This document reproduces the full frontmatter contract, the path-based naming rules,
and the loader accounting inline; the exhaustive probe-verified reference is
[`../formats/commands.md`](../formats/commands.md) (read [`../formats/skills.md`](../formats/skills.md)
first — a command is a legacy skill, and this covers only what differs).

## What it is

Custom commands have been **merged into skills** in 2.1.215. `commands/` is the **legacy layout**;
commands are **legacy but not deprecated** — no deprecation warning is emitted at load, invocation, or
in `--debug`, they are still loaded, `plugin.json` still has a first-class `commands` field, and
Anthropic's own official marketplace ships **42 command files** across 15 plugins. What survives are
differences of **layout** (single file, no bundled `scripts/`/`references/`, no progressive
disclosure), **naming** (path-derived, not frontmatter-derived), and one loader quirk that costs
listing budget (a command and same-named skill both load — §How ccstack handles it).

## Where it lives

| Scope | Path | Namespaced? | Notes |
|---|---|---|---|
| Managed / enterprise | `<managed-dir>/.claude/commands/**/*.md` | no | macOS: `/Library/Application Support/ClaudeCode/`; stat'd every startup, `ENOENT` logged at DEBUG |
| Personal (user) | `~/.claude/commands/**/*.md` | no | honours `CLAUDE_CONFIG_DIR`. **Absent on this machine** — the user has zero personal commands |
| Project | `<repo>/.claude/commands/**/*.md` | no | 18 in `wok`, 1 in `orpheus` |
| Plugin | `<plugin>/commands/**/*.md` | **yes** → `/<plugin>:<name>` | also declarable inline in `plugin.json` |
| Added directory | `<added>/.claude/commands/` | — | **NOT loaded** — unlike `skills/`, `--add-dir` does not load commands |

**Precedence follows the skills chain, not the settings chain:** managed > personal > project
(inverted from `settings.json`'s managed > project-local > project > personal). This is a distinct
resolver — do not reuse the settings-precedence order here.

**Live reload — confirmed by name** (`../formats/commands.md` §1.2). The startup log names the
watcher: `[DEBUG] Watching for changes in skill/command directories: <proj>/.claude/commands...`.
Editing a command `.md` takes effect **within the session**. Creating the top-level `commands/`
directory when it did not exist at launch needs a restart (same rule as skills).

## Configuration

**The command and skill parsers are the same code** — every field in `../formats/skills.md` §2 is
accepted, including the official-but-undocumented `created_by` / `improved_by` /
`hide-from-slash-command-tool`. The documented, commonly-used fields:

| Field | Type | Semantics in a command |
|---|---|---|
| `description` | string | drives auto-invocation; the only near-universal key (42 of the 42+20 corpus files) |
| `argument-hint` | string | e.g. `[--save]`, `[file]`; shown in the `/` menu |
| `allowed-tools` | string \| list | tool allowlist; **comma-separated string form dominates** in commands (`Read, Write, Glob, Grep`) vs YAML-list in skills — both parse, preserve whichever the file uses |
| `disable-model-invocation` | bool | manual-only; model won't auto-invoke |
| `model` | string | model override |
| `hide-from-slash-command-tool` | bool | **official, publicly undocumented** — 2 instances, both in Anthropic's marketplace. Preserve verbatim; never author |

Fields **inert** in a command because they need a directory: `name` (invocation name comes from the
path — §How ccstack handles it), and `${CLAUDE_SKILL_DIR}` (resolves to the shared `commands/` dir,
not a private asset dir — treat any command relying on it as suspect).

**The invocation name comes from the path, never from frontmatter:**

| Layout | Invocation name |
|---|---|
| `.claude/commands/deploy.md` | `/deploy` |
| `.claude/commands/dev/pr-sweep.md` | `/dev:pr-sweep` **[probed]** |
| `.claude/commands/a/b/c.md` | `/a:b:c` (nesting continues; inferred, Medium) |
| plugin `commands/review.md` | `/<plugin>:review` |

**Subdirectories are an unconditional namespace separator** — this is the biggest structural
difference from skills, where a nested `.claude/skills/` dir only produces the colon name
(`apps/web:deploy`) on collision. A `name:` in frontmatter is **ignored for invocation**.

**Frontmatter is optional and usually absent.** In the `wok` corpus, **17 of 18 files have no `---`
fence at all** — this is the dominant local style, not an edge case. A fence-less file loads with an
empty description, contributes a **name-only** listing entry, and the model has no basis to
auto-invoke it.

Two real examples:
```yaml
# ~/code/projects/wok/.claude/commands/reflect.md — the canonical shape
---
description: Analyze conversation to identify issues and optimization opportunities for instructions
argument-hint: [--save]
allowed-tools: Read, Write, Glob, Grep     # comma-separated string, not a YAML list
---
Analyze this conversation to identify issues, manual fixes, and optimization opportunities...
```
```markdown
# ~/code/projects/wok/.claude/commands/dev/pr-sweep.md  ->  /dev:pr-sweep  (NO frontmatter fence)
# /dev:pr-sweep

Run ONE PR Review Autopilot cycle. Safe to run at any moment, idempotent against the state file...
```

**Plugin-provided commands** — `plugin.json` may declare a `commands` array instead of relying on
the directory scan. Per-entry fields (recovered from the 2.1.215 binary): `source` (path to a `.md`
file) **or** `content` (inline markdown) — **not both** — plus `description`, `argument-hint`,
`model`, `allowed-tools` overrides. **When `commands` is set, the `commands/` directory is not
auto-loaded** — a directory-walk-only scanner both reports commands that never load and misses
inline-`content` commands with no file on disk.

## How the data is structured and exposed

Commands share the skills machinery end to end — the same scanner primitive, the same frontmatter
parser, and (for toggling) the same `skillOverrides` writer.

### The scanner (TypeScript)

`app/server/src/core/scanner.ts` already discovers commands, producing a generic `Surface<"command">`.
Note the **one-level, `.md`-only** walk — it does **not** join path segments into the colon name yet
(that belongs to a not-yet-built command read model):
```ts
function scanCommands(commandsDir: string, scope: ScopeName): Surface[] {
  if (!isDir(commandsDir)) return [];
  const surfaces: Surface[] = [];
  for (const entry of safeReaddir(commandsDir)) {
    const full = join(commandsDir, entry);
    if (isFile(full) && entry.endsWith(".md")) {
      surfaces.push(makeFileSurface("command", full, scope, basename(entry, ".md")));
    }
  }
  return surfaces;
}
```
`scan()` calls it for user scope (`join(userDir, "commands")`) and project scope
(`join(projClaudeDir, "commands")`). **A full command read model must upgrade this to a recursive
walk that joins segments with `:`** — a flat `readdir` misses 17 of the 18 `wok` files' identities.
The frontmatter parser is shared: `app/server/src/core/frontmatter.ts` uses the verbatim binary
regex `/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/` and the `yaml` Document API for
byte-faithful round-trip — and returns `missingFrontmatter: true` (not an error) for the fence-less
majority.

### The write path (shared with skills)

There is **no command-specific write module**, but `app/server/src/core/skill-overrides.ts` is
**definition-source agnostic** — it writes a validated invocation name into `skillOverrides.<name>`
at a chosen scope, so it already works for commands. The four states map to two operations:
```ts
export type SkillOverrideState = "on" | "name-only" | "user-invocable-only" | "off";
// remove:true  => DELETE skillOverrides.<name>  ("no opinion" — distinct from writing literal "on")
// otherwise    => SET skillOverrides.<name> = state
export function settingsPathForScope(t) {           // user -> settings.json; project -> .claude/settings.json;
  … }                                                //  local -> .claude/settings.local.json
```

### HTTP surface

**None yet.** `app/server/src/index.ts` exposes only `/api/skills*` and `/api/plugins/:id/enablement*`
routes — there is no `/api/commands` route, no command read model, and no command JSON record. Because
`skillOverrides` is name-keyed and the registry is shared, the intended exposure is to **list commands
inline on the Skills screen** with the identical 4-state control, not a separate Commands surface — so
a built command list item would reuse the `SkillListItem` shape with `source.kind` widened to mark it
`legacy commands`.

### Other levers (for the effective-config view)

| Lever | Effect on commands |
|---|---|
| `permissions.deny: ["Skill(name)"]` | blocks **model** invocation; user can still type `/name` |
| `disableSkillShellExecution` | neuters `` !`cmd` `` in commands too |
| `--disable-slash-commands` | disables all, session-scoped; also stops the watcher |
| `disableBundledSkills` | **no effect** — the binary states `.claude/commands/` is unaffected |

## How ccstack handles it

- **Tier:** Editable config. In the type model (`surface.ts`) commands are the `command`
  `SurfaceKind`, pinned `SURFACE_TIER.command = "EditableConfig"`.
- **Effect timing:** **live** — the loader watches the command directories (confirmed by the watcher
  log name); the effect-status chip reads "live".
- **Toggle:** **`skillOverrides`** — the same 4-state skill key toggles a command, **[probed]**,
  answering the format-doc's open question: **yes**. Commands need no special toggle path.
- **Reads:** the scanner discovers `Surface<"command">` today; a full read model must add the
  recursive colon-name walk and wire the shared frontmatter view.
- **Writes:** the shared `skill-overrides.ts` writer already applies (name-keyed, dry-run → apply);
  content edits would reuse the skills editor's byte-faithful path; plugin-cache commands are
  read-only.

## Honest constraints

- **The invocation name is path-derived; a `name:` field is silently ignored for invocation** — the
  same trap as `connect-chrome` in skills, but worse because no field legitimately overrides it.
- **Subdirectory namespacing is unconditional for commands, conditional for skills** — one naming
  resolver cannot serve both, and the current `scanCommands` does not yet build the colon name.
- **A command and a same-named skill BOTH load** (`../formats/commands.md` §4.2, **[probed]**). The
  skill wins at *dispatch* (`/collide` runs the skill), but the shadowed command still registers,
  **occupies a listing slot, and spends the model's ~1%-of-context listing budget on its description**
  — and one `skillOverrides` key `"collide"` necessarily hits **both** entries, so the toggle cannot
  disambiguate. A detectable, fixable anomaly that belongs beside "orphan `enabledPlugins` key" and
  "duplicate agent names" (D7 Audit).
- **Frontmatter is optional and usually absent** (17 of 18 `wok` files). A reader assuming a `---`
  fence fails on the dominant local style; a no-description command should be surfaced as an advisory
  ("no description — Claude cannot auto-invoke this"), never an error.
- **`--add-dir` loads skills but NOT commands** — ccstack must not show commands from added dirs.
- **`plugin.json`'s `commands` array suppresses the `commands/` directory scan** and supports an
  inline-`content` form with no file on disk — read the manifest first, fall back to the walk only
  when the field is absent.
- **`skillOverrides` for a namespaced command is keyed by the full colon name** (`"dev:pr-sweep":
  "off"`) — inferred (Medium); the probe used an unnamespaced command. Verify before shipping the
  toggle for namespaced commands.
- **Commands are legacy, not deprecated** — ccstack must not display a deprecation notice; that would
  be inaccurate and would nag users about Anthropic's own plugins they cannot edit.
- **Migration to `skills/x/SKILL.md`** is offered as a one-click, nearly-lossless `git mv` + at most
  one frontmatter line — but a **namespaced command cannot convert without renaming** (`a/b.md` →
  `/a:b` is not a legal directory name; offer `a-b` and warn the invocation name changes), and if the
  body uses `${CLAUDE_SKILL_DIR}` its meaning changes (shared dir → private skill dir). ccstack should
  **not** bulk-convert the 17 `wok` files whose colon namespace is the organising principle.

## Build status

**Surface type model + scanner discovery only — no read model, no routes, no UI.** Nav shows
**Commands** as a row (3 legacy commands loaded in the current context); only Skills has a real
screen. What exists: the `command` `SurfaceKind` + tier in `surface.ts`, and `scanCommands()`
producing `Surface<"command">` (one-level, `.md`-only). What is **absent**: any command read model
(no colon-name resolver, no frontmatter-view wiring), any `/api/commands` route, the both-load
anomaly detector, and any UI. Because `skillOverrides` and the shared parser already cover both
surfaces, the built Skills machinery largely applies — the remaining work is the recursive naming
resolver, the anomaly detector, and listing commands inline on the Skills screen.

## Source

`../formats/commands.md` (§1 locations/precedence, §2 path-derived naming, §3 frontmatter, §4.2 the
both-load anomaly, §5 plugin `commands` array, §8.1 the `skillOverrides` probe, §9 migration). Read
`../formats/skills.md` first. Code: `app/server/src/core/{scanner,frontmatter,skill-overrides}.ts`,
`app/server/src/index.ts`. Decision D7 (both-load anomaly → Audit).

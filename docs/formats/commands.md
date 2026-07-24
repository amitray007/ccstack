# Format reference — Commands (`commands/*.md`)

> Validated against **Claude Code 2.1.215** (`~/.local/share/claude/versions/2.1.215`, 247 MB
> compiled Bun executable; schema strings via `strings -a`). Behaviour claims marked
> **[probed]** were verified by running the real binary in a `CLAUDE_CONFIG_DIR` sandbox
> (technique: `merge-semantics-tests.md` §1). The user's live config was proven byte-identical
> before and after — `~/.claude/settings.json` sha256 `245c8627…` unchanged, and no
> `~/.claude/commands/`, `workflows/`, or `agent-memory/` directory was created.
>
> Corpus: **20 command files** in real load paths (18 in `~/code/projects/sample-workspace/.claude/commands/`,
> 1 in `sample-app`, plus the official-marketplace plugin commands). `~/.claude/commands/` **does not
> exist** on this machine — the user has zero personal commands.
>
> Primary sources: <https://code.claude.com/docs/en/skills> (the format lives on the *skills*
> page, not `commands.md`) · <https://code.claude.com/docs/en/commands> (built-in reference only)
>
> **Read [`skills.md`](./skills.md) first.** A command is a legacy-layout skill. This document
> covers only what *differs*; it does not repeat the frontmatter semantics.

---

## 0. The one-paragraph answer

Custom commands have been **merged into skills**. `.claude/commands/deploy.md` and
`.claude/skills/deploy/SKILL.md` both produce `/deploy`, share one frontmatter parser, and one
loader. Commands are **legacy but not deprecated**: no deprecation warning is emitted, they are
still loaded, and Anthropic's own official marketplace ships 42 of them. The differences that
survive are **layout** (single file, no bundled assets), **naming** (filename + subdirectory
namespace), and one **loader quirk** ([§4.2](#42-a-command-and-a-skill-with-the-same-name-both-load--doc-vs-reality)) that costs listing budget.
`skillOverrides` **does** toggle a command **[probed]** — this was the open question in the brief,
and the answer is yes.

---

## 1. Canonical locations and precedence

| Scope | Path | Namespaced? | Notes |
|---|---|---|---|
| Managed / enterprise | `<managed-dir>/.claude/commands/**/*.md` | no | macOS: `/Library/Application Support/ClaudeCode/`. Probed: stat'd on every startup, `ENOENT` logged at DEBUG when absent |
| Personal (user) | `~/.claude/commands/**/*.md` | no | honours `CLAUDE_CONFIG_DIR` |
| Project | `<repo>/.claude/commands/**/*.md` | no | |
| Plugin | `<plugin>/commands/**/*.md` | **yes** → `/<plugin>:<name>` | also declarable inline in `plugin.json` (§5) |
| Added directory | `<added>/.claude/commands/` | — | **not loaded.** Unlike `skills/`, `--add-dir` does **not** load commands |

The `--add-dir` asymmetry is load-bearing and easy to get wrong: the official docs say
*"Other `.claude/` configuration such as commands and output styles is not loaded from additional
directories."* `skills/` is the sole exception. ccstack must not show commands from added dirs.

### 1.1 Precedence follows the *skills* chain, not the settings chain

Commands are resolved inside the skill registry, so they inherit **managed > personal > project**
(inverted from `settings.json`'s managed > project-local > project > personal). See
[`skills.md` §1.1](./skills.md#11-precedence-and-shadowing--read-this-carefully). Do not reuse
one resolver for both surfaces.

### 1.2 Live reload — confirmed by name **[probed]**

The startup log names the watcher explicitly:

```
[DEBUG] Watching for changes in skill/command directories: <proj>/.claude/commands...
```

Editing a command `.md` takes effect **within the session**. Creating the top-level `commands/`
directory when it did not exist at launch needs a restart (same rule as skills). ccstack's
effect-status chip should read **"live"**.

---

## 2. The invocation name comes from the path, never from frontmatter

There is no `name` field in a command's frontmatter contract. The name is derived:

| Layout | Invocation name |
|---|---|
| `.claude/commands/deploy.md` | `/deploy` |
| `.claude/commands/dev/pr-sweep.md` | `/dev:pr-sweep` **[probed]** |
| `.claude/commands/a/b/c.md` | `/a:b:c` (nesting continues; **inferred**, Medium confidence — only one level exists in the corpus) |
| plugin `commands/review.md` | `/<plugin>:review` |
| plugin `commands/pr/check.md` | `/<plugin>:pr:check` (**inferred**, Medium) |

**Subdirectories are a namespace separator, not a scope.** This is the single biggest structural
difference from skills, where a nested `.claude/skills/` is a *discovery location* and the
directory-qualified name (`apps/web:deploy`) only appears on collision. For commands the colon
name is unconditional.

Probed directly: `.claude/commands/ns/nested.md` was enumerated by a live session as `ns:nested`.

If a file sets `name:` in frontmatter it is **ignored for invocation** — the same trap as
`skills.md` §7's `connect-chrome` case, but worse, because no field legitimately overrides it.

---

## 3. Frontmatter reference

**The command and skill parsers are the same code.** Every field in
[`skills.md` §2](./skills.md#2-frontmatter--documented-fields) is accepted here, including the
official-but-undocumented `created_by` / `improved_by` / `hide-from-slash-command-tool`. The
official docs state this directly: *"Files in `.claude/commands/` still work and support the same
frontmatter."*

Fields that are **meaningless in a command** because they need a directory:

| Field | Why inert here |
|---|---|
| `name` | invocation name comes from the filename (§2) |
| `${CLAUDE_SKILL_DIR}` (substitution, not a field) | resolves to the **containing `commands/` directory**, shared by every sibling command — not a private asset dir. Confidence: **Medium**, inferred from the shared loader; not probed. Treat any command relying on it as suspect |

### 3.1 Observed frequency across the 20-file corpus + official plugin commands

| Key | Count | Status |
|---|---:|---|
| `description` | 42 | documented; the only near-universal key |
| `argument-hint` | 28 | documented |
| `allowed-tools` | 26 | documented |
| `hide-from-slash-command-tool` | 2 | **official, undocumented publicly** — in the binary's key list. Both instances in Anthropic's official marketplace. Preserve; never author |
| `disable-model-invocation` | 2 | documented |

Notably absent versus the skills corpus: **no `version`, no `metadata`, no `triggers`, no
`preamble-tier`**. Command files in the wild are dramatically cleaner than skill files — the
gstack generator that produces most of the inert keys only emits `SKILL.md`. Round-trip risk is
correspondingly lower, but the [§7](#7-how-ccstack-must-write-a-command) rules still apply.

**A command with no frontmatter at all is valid and common.**
`/Users/example/code/projects/sample-workspace/.claude/commands/dev/pr-sweep.md` opens directly with
`# /dev:pr-sweep` — no `---` fence anywhere. It loads fine, with an empty description. ccstack's
reader must not treat missing frontmatter as an error, and its editor must be able to *add* a
fence to a file that has none without disturbing the body.

---

## 4. How commands relate to skills

### 4.1 What actually differs

| Dimension | `commands/x.md` | `skills/x/SKILL.md` |
|---|---|---|
| Layout | one file | directory; supports bundled `scripts/`, `reference.md`, … |
| Progressive disclosure | none — no sibling files to reference | yes |
| Invocation name | filename, `:`-joined subdirs | directory name |
| Frontmatter contract | identical | identical |
| `$ARGUMENTS`, `!`cmd`` injection, `allowed-tools` | identical | identical |
| Auto-invocation by the model | **yes** — same Skill tool | yes |
| Loader accounting | counted as `legacy commands: N` | counted under `user:` / `project:` |
| `skillOverrides` | **applies** [probed] | applies |
| `--add-dir` discovery | **no** | yes |
| Live reload | yes | yes |

The startup log makes the shared-registry design explicit **[probed]**:

```
[DEBUG] getSkills returning: 4 skill dir commands, 0 plugin skills, 32 bundled skills, …
[DEBUG] Loaded 4 unique skills (4 unconditional, 0 conditional, managed: 0, user: 0,
        project: 1, additional: 0, legacy commands: 3)
```

`legacy commands` is the loader's own vocabulary. ccstack should reuse it verbatim in the
provenance column, consistent with the "reuse Claude Code's provenance vocabulary" rule in
`README.md` §1.8.

### 4.2 A command and a skill with the same name BOTH load — doc-vs-reality

The docs say: *"if a skill and a command share the same name, the skill takes precedence."*

**Probed, and the answer is more subtle than that sentence.** With
`.claude/commands/collide.md` and `.claude/skills/collide/SKILL.md` both present:

- Invoking `/collide` ran the **skill** — docs correct on *execution*.
- But the loader reported `4 unique skills … project: 1, legacy commands: 3`, i.e. **both entries
  were registered**, and a live session listed both descriptions when asked about `/collide`.

So precedence is applied at **dispatch**, not at **load**. The shadowed command still:

- occupies a slot in the skill listing sent to the model,
- **spends listing budget on its description** (the 1%-of-context budget in
  [`skills.md` §4](./skills.md#4-directory-layout-and-progressive-disclosure)),
- can confuse the model, which sees two conflicting descriptions for one `/name`.

**This is a real, silent misconfiguration ccstack can detect and fix on day one.** It belongs
next to "orphan `enabledPlugins` key" and "duplicate agent names" in the anomaly list
(`README.md` §1.5). Recommended surfacing: *"`/collide` is defined twice. The skill wins when
invoked, but the command's description still costs listing budget. Delete the command or rename
one."* Confidence: **High** (directly probed).

### 4.3 Are commands deprecated?

**No — legacy, not deprecated.** Evidence, weighed:

Against deprecation:
- No deprecation warning at load time, at invocation, or in `--debug` **[probed]**.
- Anthropic's own `claude-plugins-official` marketplace ships **42 command files** across 15
  plugins in 2.1.215 — more commands than skills in some of those plugins.
- `plugin.json` still has a **first-class `commands` field with a full schema** (§5), including
  an inline-`content` form that has no skill equivalent.
- The official docs' wording is *"still work"* and *"Skills are recommended"* — a soft steer.

For eventual deprecation:
- The loader's internal label is literally `legacy commands`.
- The public format documentation now lives on the **skills** page; `docs/en/commands` is a
  built-in-command reference and no longer documents the file format at all.
- Every capability added since the merge (bundled assets, `context: fork`, `paths`) is
  skill-only in practice.

**ccstack guidance:** present commands as *legacy-format skills in the same list* (as
`skills.md` §5 already prescribes), offer conversion, and **do not** display a deprecation
warning — that would be inaccurate and would nag users about Anthropic's own plugins they cannot
edit.

---

## 5. Plugin-provided commands

Plugin commands are namespaced `/<plugin>:<command>` and **cannot collide** with user or project
commands — same guarantee as plugin skills.

`plugin.json` may declare commands explicitly instead of relying on the `commands/` directory
scan. Recovered schema descriptions from the 2.1.215 binary:

| Field | Description (verbatim from binary) |
|---|---|
| `source` | "Path to command markdown file, relative to plugin root" |
| `content` | "Inline markdown content for the command" |
| `description` | "Command description override" |
| `argument-hint` | "Hint for command arguments (e.g., \"[file]\")" |
| `model` | "Default model for this command" |
| `allowed-tools` | "Tools allowed when command runs" |

Two rules the binary enforces:

> `Command must have either "source" (file path) or "content" (inline markdown), but not both`

> `List of command file or skill directory paths. When set, the commands/ directory is not auto-loaded.`

**The second rule matters for ccstack's scanner.** If a plugin's `plugin.json` declares a
`commands` array, the `commands/` directory is **not** scanned — enumerating it by directory walk
alone will report commands that never load, and miss inline-`content` commands that have no file
at all. The scanner must read `plugin.json` first and only fall back to the directory scan when
the field is absent. (The same rule applies to `agents` and `output-styles`; see
[`plugins.md`](./plugins.md).)

Live corpus: 42 command files under
`/Users/example/.claude/plugins/marketplaces/claude-plugins-official/plugins/*/commands/`, plus
`compound-engineering-plugin/src/commands/`. None of the installed plugins on this machine use
the inline-`content` form, so that path is **unexercised locally** — schema-derived only,
confidence **Medium**.

---

## 6. Real harvested examples

### 6.1 The canonical shape

`/Users/example/code/projects/sample-workspace/.claude/commands/reflect.md`

```yaml
---
description: Analyze conversation to identify issues and optimization opportunities for instructions
argument-hint: [--save]
allowed-tools: Read, Write, Glob, Grep
---

Analyze this conversation to identify issues, manual fixes, and optimization opportunities...
```

Note `allowed-tools` as a **comma-separated string** here, versus the YAML-list style dominant in
the skills corpus. Both parse. **ccstack must preserve whichever form the file uses** — see
[`skills.md` §8.2](./skills.md#82-must-never-be-reformatted).

### 6.2 Namespaced, and with no frontmatter at all

`/Users/example/code/projects/sample-workspace/.claude/commands/dev/pr-sweep.md` → `/dev:pr-sweep`

```markdown
# /dev:pr-sweep

Run ONE PR Review Autopilot cycle. Safe to run at any moment, idempotent
against the state file...
```

No `---` fence. Loads with an empty description, which means it contributes a **name-only** entry
to the listing and the model has no basis to auto-invoke it. ccstack should surface this as an
advisory ("no description — Claude cannot auto-invoke this"), not an error. The `sample-workspace` corpus has
17 such files: this is the *dominant* local style, not an edge case.

### 6.3 A command that is a thin shim over an agent

`/Users/example/code/projects/sample-app/.claude/commands/audit-claude-env-vars.md` — `description`
only, body delegates to a subagent of the same name. Relevant to ccstack because renaming or
disabling the command silently strips the documented entry point to an agent that still exists.
Toggle warnings should mention body-referenced agents, the same way `skills.md` §6.2 warns that
disabling `careful` removes a safety hook.

---

## 7. How ccstack must READ and WRITE a command

**Read:** identical to [`skills.md` §7](./skills.md#7-how-ccstack-must-read-a-skill) — same
frontmatter regexes, same real-YAML-parser requirement, same leniency toward missing/malformed
frontmatter. Two additions:

1. **Walk `commands/` recursively** and build the name by joining path segments with `:`. A
   flat `readdir` misses 17 of the 18 files in the `sample-workspace` corpus.
2. **Only `.md` is loaded.** Confidence **Medium** (inferred from the skill loader's file
   filter; not probed for commands specifically). Report non-`.md` files in a `commands/`
   directory as ignored rather than hiding them.

**Write:** identical rules — Document-API round-tripping, byte-faithful body preservation, atomic
same-directory rename, re-stat before write. Plugin-cache commands are **read-only**
([`skills.md` §8.3](./skills.md#83-plugin-cache-files-are-not-yours)).

Add every corpus command file to the byte-exact round-trip golden-fixture suite alongside the 195
`SKILL.md` files. The comma-separated `allowed-tools` in §6.1 and the fence-less file in §6.2 are
exactly the cases a naive serializer breaks.

---

## 8. Enable/disable mechanics

### 8.1 `skillOverrides` toggles commands — **[probed], answers the brief's key question**

The brief asked whether any mechanism can toggle a command. **Yes: `skillOverrides` works,
unmodified.** Probed directly:

```json
{ "skillOverrides": { "cmdprobe": "off" } }
```

With this in `.claude/settings.json` and `.claude/commands/cmdprobe.md` present, a live session
reported `cmdprobe` as **not available**; without it, the same session listed it. All four states
(`on` / `name-only` / `user-invocable-only` / `off`) are name-keyed and the registry is shared, so
they apply uniformly.

**Consequence for ccstack: commands need no special toggle path.** The same non-destructive,
per-scope, reversible, `/skills`-consistent control described in
[`skills.md` §9.1](./skills.md#91-there-is-a-native-per-skill-toggle-in-21215--skilloverrides)
covers both surfaces. This is a genuine simplification — the Skills screen can list commands
inline with an identical control, exactly as `skills.md` §5 recommends.

Key-collision caveat: `skillOverrides` is keyed by **bare invocation name**. A namespaced command
is keyed by its full colon name (`"dev:pr-sweep": "off"`) — **inferred**, confidence **Medium**;
the probe used an unnamespaced command. Verify before shipping the toggle for namespaced commands.
For the §4.2 both-load collision case, one key `"collide"` necessarily hits **both** entries;
`skillOverrides` cannot disambiguate them, which is another reason to surface the collision as a
fixable anomaly rather than something to route around.

### 8.2 Other levers

| Lever | Effect on commands |
|---|---|
| `permissions.deny: ["Skill(name)"]` | blocks **model** invocation; user can still type `/name` |
| `disableSkillShellExecution` | neuters `` !`cmd` `` in commands too (docs name commands explicitly) |
| `--disable-slash-commands` | disables all, session-scoped; also stops the watcher |
| `disableBundledSkills` | **no effect** — the binary states `.claude/commands/` is unaffected |
| deleting / moving the file | destructive fallback; same objections as `skills-disabled/` ([`skills.md` §9.2](./skills.md#92-the-skills-disabled-move-strategy--fallback-only)) |

`disableBundledSkills`' description in the binary is explicit and worth quoting, because it is the
one place commands are called out as protected:

> "bundled skills and workflows are removed entirely; built-in slash commands stay typable but are
> hidden from the model. Plugins, `.claude/skills/`, and `.claude/commands/` are unaffected."

---

## 9. Migration path: `commands/x.md` → `skills/x/SKILL.md`

ccstack should offer this as a one-click action. It is nearly lossless:

| Step | Detail |
|---|---|
| 1 | `mkdir .claude/skills/<name>/` — for a namespaced command `a/b.md`, the skill name **must** become `a:b`, which is not a legal directory name. **Namespaced commands cannot be converted without renaming.** Offer a flat name (`a-b`) and warn that the invocation name changes from `/a:b` to `/a-b` |
| 2 | move the file to `SKILL.md`, byte-for-byte — frontmatter is already compatible |
| 3 | delete `name:` if present, since the directory now decides identity |
| 4 | **do not** add `name:`, `version:`, or reformat anything |
| 5 | if the body uses `${CLAUDE_SKILL_DIR}`, its meaning **changes** (from the shared `commands/` dir to the new private skill dir). Flag for manual review — this is the only semantic break |
| 6 | if a `skillOverrides` entry exists for the old name, it keeps working unless step 1 renamed it — then rewrite the key in the same commit |

**Round-trip safety:** the migration is a `git mv` plus at most one frontmatter line, so
git-based undo stays meaningful. Do it as its own commit, never bundled with a content edit.

**When *not* to migrate:** plugin-cache commands (not the user's files), and any command whose
value is purely its namespace (`/dev:*`, `/oncall:*`, `/rm:*` in `sample-workspace` — 17 files whose colon
names are the organising principle). For those the correct advice is "leave it"; converting 17
namespaced commands to 17 flat skill directories is a downgrade. ccstack should **not** offer
bulk-convert-all.

---

## 10. Version caveats (2.1.215 baseline)

| Feature | Requires | Status |
|---|---|---|
| Commands and skills share one registry / frontmatter | ≤ 2.1.145 (predates this baseline) | available |
| Skill stacking `/a /b args` — works with commands too | 2.1.199 | available |
| `skillOverrides: "off"` hides from Remote Control / SDK | 2.1.199 | available |
| `${CLAUDE_PROJECT_DIR}` in body and `allowed-tools` | 2.1.196 | available |
| `/agents` demoted to a pointer (commands unaffected) | 2.1.198 | available |

---

## 11. Doc-vs-reality discrepancies

1. **A command and a same-named skill BOTH load** (§4.2). The docs' "the skill takes precedence"
   describes dispatch only. The shadowed command still consumes a listing slot and its
   description still reaches the model. **[probed], High confidence.** This is a detectable,
   fixable anomaly and should be a named acceptance check.

2. **There is no `commands.md` format documentation.** `docs/en/commands` is a built-in-command
   reference; the file format is documented only as an aside on the skills page. Anyone building
   from the obvious URL gets nothing. Cite the skills page.

3. **`skillOverrides` toggles commands, and this is documented nowhere.** The setting is
   described purely in skill terms. **[probed], High confidence** — and it is the finding that
   most simplifies ccstack's build.

4. **Subdirectory namespacing is unconditional for commands, conditional for skills.**
   `commands/dev/pr-sweep.md` is *always* `/dev:pr-sweep` **[probed]**; a nested skill only gets
   its `apps/web:deploy` form on collision. One naming resolver cannot serve both.

5. **`--add-dir` loads skills but not commands.** An asymmetry with no stated rationale, easy to
   implement wrongly.

6. **`plugin.json`'s `commands` array suppresses the `commands/` directory scan**, and supports
   an inline-`content` form with no file on disk. A directory-walk-only scanner is wrong in both
   directions. Schema-derived; **Medium** confidence (unexercised in the local corpus).

7. **Frontmatter is optional and usually absent in practice** — 17 of 18 files in the `sample-workspace`
   corpus have none. A reader that assumes a `---` fence fails on the dominant local style.

8. **`hide-from-slash-command-tool` ships in Anthropic's own official plugin commands** (2
   instances) while being publicly undocumented. Preserve verbatim; never author.

9. **Commands are legacy, not deprecated** (§4.3). No warning is emitted and Anthropic ships 42
   of them. ccstack must not display a deprecation notice.

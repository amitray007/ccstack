# Format reference — Skills (`SKILL.md`)

> Validated against **Claude Code 2.1.215** (`~/.local/share/claude/versions/2.1.215`, a single
> 247 MB compiled Bun executable — not readable JS; schema strings extracted with `strings -a`).
> Corpus: 195 `SKILL.md` files in real load paths on this machine (53 personal + 5 plugin
> marketplaces + 8 project scopes). Where docs and reality disagree, reality wins and is called
> out in [§11 Doc-vs-reality](#11-doc-vs-reality-discrepancies).
>
> Primary sources: <https://code.claude.com/docs/en/skills> ·
> <https://code.claude.com/docs/en/plugins-reference> ·
> Agent Skills open standard <https://agentskills.io>

---

## 1. Canonical locations and precedence

A skill is **a directory containing `SKILL.md`**. The directory name — not the frontmatter
`name` — is the invocation name in every scope except a plugin-root `SKILL.md`.

| Scope | Path | Applies to | Namespaced? |
|---|---|---|---|
| Managed / enterprise | `.claude/skills/<name>/SKILL.md` inside the managed-settings directory (macOS: `/Library/Application Support/ClaudeCode/`) | all users in the org | no |
| Personal (user) | `~/.claude/skills/<name>/SKILL.md` | all your projects | no |
| Project | `<repo>/.claude/skills/<name>/SKILL.md` | that project | no |
| Nested project | `<repo>/<sub>/.claude/skills/<name>/SKILL.md` | on-demand, when Claude touches files under `<sub>` | on collision → `<sub>:<name>` |
| Added directory | `<added>/.claude/skills/<name>/SKILL.md` via `--add-dir` / `/add-dir` **only** | that session | no |
| Plugin | `<plugin>/skills/<name>/SKILL.md` | wherever the plugin is enabled | **yes** → `/<plugin>:<name>` |
| Plugin root | `<plugin>/SKILL.md` (only when the plugin has no `skills/` dir and no `skills` manifest field) | as above | yes |
| Legacy command | `.claude/commands/<name>.md` / `~/.claude/commands/<name>.md` | same as its scope | no |

### 1.1 Precedence and shadowing — read this carefully

The documented rule is **inverted from the settings.json precedence chain**, and this is the
single most likely place for ccstack to get the effective-config view wrong:

> "When skills share the same name across levels, **enterprise overrides personal, and personal
> overrides project**. A skill at any of these levels also overrides a bundled skill with the same
> name." — <https://code.claude.com/docs/en/skills#where-skills-live>

So for skills the order is **managed > personal > project > bundled**. For `settings.json` it is
managed > project-local > project > personal. **ccstack must not reuse one precedence resolver for
both surfaces.** (This also contradicts the neighbouring sub-agents page, which puts project above
user — see [§11](#11-doc-vs-reality-discrepancies).)

Collision rules:

- **Personal vs plugin: no collision is possible.** Plugin skills always live under the
  `plugin-name:skill-name` namespace, so a personal `review` and a plugin `review` coexist as
  `/review` and `/pr-review-toolkit:review`. Answering the brief's question directly: *nothing is
  shadowed* — both remain invocable, and only the unnamespaced one answers to the bare `/review`.
- **Skill vs legacy command, same name and scope:** the skill wins.
- **Nested project skills never shadow.** Both stay available; the nested one is renamed
  `<dir-path>:<name>` (e.g. `apps/web:deploy`). Invoking the bare `/deploy` loads the root skill
  *and* appends a list of directory-qualified variants with an instruction to also invoke any whose
  directory holds the files in play. Requires ≥ 2.1.203.
- **Bundled skills** (`/doctor`, `/code-review`, `/verify`, `/run`, `/simplify`, `/commit`,
  `/loop`, `/claude-api`, `/dataviz`, `/artifact-design`, …) are shadowed by any same-named skill at
  managed/personal/project scope. Confirmed present as literals in the 2.1.215 binary.

### 1.2 Symlinks are live on this machine — handle them

Four of the 53 personal skills are symlinks to a directory outside `~/.claude/skills`:

```
/Users/maverick/.claude/skills/find-skills       -> ../../.agents/skills/find-skills
/Users/maverick/.claude/skills/opentui           -> ../../.agents/skills/opentui
/Users/maverick/.claude/skills/emil-design-eng   -> ../../.agents/skills/emil-design-eng
/Users/maverick/.claude/skills/review-animations -> ../../.agents/skills/review-animations
```

Claude Code follows the symlink and reads `SKILL.md` from the target; if the same target is
reachable from two locations it loads the skill **once**. Consequences for ccstack:

- Scan with symlink-following **and** record both the link path and the resolved real path.
  De-duplicate the skill list on `realpath`, not on the link path.
- **Never write through a symlink without telling the user.** Editing
  `~/.claude/skills/opentui/SKILL.md` mutates `~/.agents/skills/opentui/SKILL.md`, which may be a
  separate git repo with its own lifecycle. Surface the resolved target in the quick-edit panel.
- The "move to `skills-disabled/`" strategy ([§9](#9-enabledisable-mechanics)) is safe on a symlink
  (it moves the link, not the target), but a re-install of the owning tool will recreate the link.

### 1.3 Skills-directory plugins (a skill folder that is secretly a plugin)

Any folder under a skills directory that contains `.claude-plugin/plugin.json` loads as a **plugin**
named `<name>@skills-dir` on the next session — no marketplace, no install, discovered in place.

| Layout | Loads as |
|---|---|
| `<skills-dir>/foo/SKILL.md`, no manifest | a plain skill `foo` |
| `<skills-dir>/foo/.claude-plugin/plugin.json` | a plugin `foo@skills-dir` that can also bundle agents, hooks, MCP servers |

ccstack **must probe for `.claude-plugin/plugin.json` in every skill directory** before classifying
it as a plain skill, or it will show a plugin as a skill and offer the wrong controls. None exist on
this machine today, but `claude plugin init` scaffolds them into `~/.claude/skills/<name>/`, so a
user can create one at any time. Project-scope `@skills-dir` plugins load **only** from the
`.claude/skills/` of the launch directory — they do not walk up to the repo root the way plain
skills do.

### 1.4 Discovery walk

- Project skills load from `.claude/skills/` in the cwd **and every parent up to the repo root**.
- Nested `.claude/skills/` below the cwd load **on demand** when Claude touches files there.
- `--add-dir` is an explicit exception to the "additional directories grant file access, not
  configuration" rule: `.claude/skills/` inside an added dir *is* loaded. The
  `permissions.additionalDirectories` **setting** does not do this.

### 1.5 Live reload

`SKILL.md` **text** changes take effect within the current session — no `/reload-plugins`, no
restart. Two exceptions:

- Creating a **top-level skills directory that did not exist at session start** needs a restart
  (the watcher only covers directories present at launch).
- For a skill folder that is also a plugin (§1.3), changes to `hooks/`, `.mcp.json`, `agents/`,
  `output-styles/` need `/reload-plugins`.

This is a **correction to `cc-surface-facts.md` §8**, which says skills need `/reload-plugins`.
Plain skills do not. ccstack's effect-status chip should read **"live"** for plain-skill edits.

---

## 2. Frontmatter — documented fields

Frontmatter is YAML between `---` fences. **All fields are optional**; only `description` is
recommended. Field list per <https://code.claude.com/docs/en/skills#frontmatter-reference>, with
semantics cross-checked against the internal schema descriptions recovered from the 2.1.215 binary
(quoted below as *[binary]* where they are more precise than the public docs).

| Field | Type | Default | Semantics | Gating |
|---|---|---|---|---|
| `name` | string | directory name | **Display label only.** Does *not* set the invocation name except for a plugin-root `SKILL.md`. *[binary]* "Display name. Defaults to the filename without extension." | — |
| `description` | string | first paragraph of body | What it does + when to use. Drives model auto-invocation. Combined `description` + `when_to_use` truncated at 1536 chars in the listing. | — |
| `when_to_use` | string | — | Extra trigger guidance; appended to `description`, counts toward the 1536 cap. *[binary]* "Becomes part of the tool description." | — |
| `argument-hint` | string | — | Autocomplete placeholder, e.g. `[issue-number]`. Cosmetic. | — |
| `arguments` | string \| list | — | Named positional args enabling `$name` substitution. Space-separated string or YAML list; names map to positions in order. | — |
| `disable-model-invocation` | bool | `false` | `true` ⇒ only the user can invoke via `/name`; description is kept **out** of context entirely. Also blocks preloading into subagents, and (≥2.1.196) blocks scheduled-task firing. | ≥2.1.196 for the scheduled-task clause |
| `user-invocable` | bool | `true` | `false` ⇒ hidden from the `/` menu; only the model can invoke. **Menu visibility only — does not block Skill-tool access.** | — |
| `allowed-tools` | string \| list | — | Pre-approves tools **for the invoking turn only**; grant clears on the next user message. Does *not* restrict — it only skips prompts. Supports permission-rule syntax: `Bash(git add *)`. | — |
| `disallowed-tools` | string \| list | — | Removes tools from the pool while active; clears on next user message. *[binary]* `disallowedTools` is the "canonical (normalized) alias" — **both spellings parse**. | — |
| `model` | string | session model | `haiku`\|`sonnet`\|`opus`\|`fable`\|full ID\|`inherit`. Applies for the rest of the current turn; **not persisted to settings**. Silently ignored if excluded by org `availableModels`. | — |
| `effort` | string \| int | inherits | `low`\|`medium`\|`high`\|`xhigh`\|`max`. *[binary]* "or an integer" — an undocumented accepted form. | — |
| `context` | enum | `inline` | `inline` \| `fork`. `fork` runs the skill as a subagent with SKILL.md as the prompt; no conversation history. | — |
| `agent` | string | `general-purpose` | Which subagent type executes when `context: fork`. Built-ins (`Explore`, `Plan`, `general-purpose`) or any custom agent name. | — |
| `hooks` | object | — | Hooks scoped to this skill's lifecycle. *[binary]* "Same shape as settings.json `hooks`." | — |
| `paths` | string \| list | — | Globs limiting **auto-activation**. *[binary]* "The skill only loads when the model touches matching files." Same format as path-specific rules. | — |
| `shell` | enum | `bash` | `bash` \| `powershell` for `` !`cmd` `` blocks. *[binary]* "Defaults to bash **regardless of platform**." | — |
| `version` | string | — | **Documented in the binary schema but absent from the public frontmatter table.** Accepted and inert for behaviour. See [§3](#3-frontmatter--observed-in-the-wild). | — |

### 2.1 The authoritative accepted-key set (recovered from the 2.1.215 binary)

The parser's key list, extracted verbatim from the compiled executable, is a **union across
skills + agents + plugin-manifest + output-style schemas**. Skill-relevant members:

```
name  description  model  allowed-tools  argument-hint  arguments
disable-model-invocation  user-invocable  effort  shell  version
when_to_use  paths  hooks  context  agent  created_by  improved_by
metadata  license  compatibility  hide-from-slash-command-tool
```

Three of these appear in **no public documentation at all**:

| Key | Assessment |
|---|---|
| `created_by` | **Official, undocumented.** Also present as a `created_by TEXT` column in an internal SQLite schema and as a `skill_created_by` telemetry field. Almost certainly written by `skill-creator` / `/skillify` provenance tooling. ccstack should preserve it verbatim and never author it. |
| `improved_by` | **Official, undocumented.** Always adjacent to `created_by`; same provenance role. Preserve, don't author. |
| `hide-from-slash-command-tool` | **Official, undocumented.** Name implies a stronger variant of `user-invocable: false` aimed at the Skill tool surface. Unused in the local corpus. Do not author; surface read-only if encountered. |

---

## 3. Frontmatter — observed in the wild

Frequency across the **195 `SKILL.md` files in real load paths** on this machine (excludes
`node_modules` and vendored `.agents/` trees, which are not load paths):

| Key | Count | Status | Notes |
|---|---:|---|---|
| `name` | 195 | documented | present in 100% of files despite being optional |
| `description` | 195 | documented | 100%; ~62% use a `\|` block scalar |
| `metadata` | 61 | **official, undocumented in the frontmatter table** | nested map. Real values: `{author: Shopify, version: "1.0"}`, `{version: 2.1.0}`, `{references: core, react, solid}`. In the binary's key list — a real plugin-manifest field being reused on skills. Inert for skills. |
| `allowed-tools` | 53 | documented | most often a YAML list, not a string |
| `version` | 47 | **in binary schema, absent from public docs** | semver strings. Purely informational. |
| `triggers` | 47 | **third-party convention (gstack)** | YAML list of trigger phrases. **Not in the binary key list ⇒ inert.** Duplicates what `when_to_use` does officially. |
| `argument-hint` | 38 | documented | |
| `preamble-tier` | 35 | **third-party convention (gstack)** | integers 1–4. **Absent from the binary ⇒ dead metadata.** Consumed by gstack's own generator, not by Claude Code. |
| `compatibility` | 16 | **official, undocumented for skills** | in binary key list. Free text: `"Claude Code, Claude Desktop, Cursor"`. A plugin-manifest field reused here. Inert. |
| `disable-model-invocation` | 10 | documented | always `true` |
| `gbrain` | 6 | **third-party (gstack)** | dead |
| `benefits-from` | 4 | **third-party (gstack)** | e.g. `[office-hours]`; dead |
| `hooks` | 4 | documented | real, functional — see [§6.2](#62-example-b--functional-frontmatter-hooks-real-and-load-bearing) |
| `interactive` | 4 | **third-party (gstack)** | dead |
| `effort` | 3 | documented | `high` |
| `license` | 1 | **official, undocumented for skills** | in binary key list; plugin-manifest field. Inert. |
| `tools` | 1 | **wrong key — silently ignored** | at `claude-plugins-official/claude-code-setup/1.0.0/skills/claude-automation-recommender/SKILL.md`, value `Read, Glob, Grep, Bash`. `tools` is an **agent** field; the skill field is `allowed-tools`. This is a real bug shipped in an official Anthropic plugin. |
| `ce_platforms` | 1 | third-party (compound-engineering) | dead |
| `context` | 1 | documented | `fork` |
| `agent` | 1 | documented | `Explore` |

**Takeaway for ccstack:** roughly **a third of the keys in the wild are inert**. The
frontmatter-as-form editor must render unknown keys as *preserved but unmanaged* — never drop them,
never validate them into an error, and label them ("not read by Claude Code 2.1.215") rather than
offering to fix them. A "clean up unknown keys" feature would silently break gstack's own generator.

---

## 4. Directory layout and progressive disclosure

```
my-skill/
├── SKILL.md            # required, the only file loaded at invocation
├── reference.md        # loaded only if SKILL.md tells Claude to read it
├── examples/sample.md
└── scripts/validate.sh # executed, never loaded into context
```

Loading model:

1. **Always in context:** name + `description` (+ `when_to_use`), for every skill without
   `disable-model-invocation: true`. This listing has a **budget of 1% of the model's context
   window** (`skillListingBudgetFraction`, or `SLASH_COMMAND_TOOL_CHAR_BUDGET` for a fixed char
   count). Names always survive; **descriptions get dropped starting with least-used skills** when
   the budget overflows. Per-entry cap 1536 chars (`skillListingMaxDescChars`).
2. **On invocation:** the whole rendered `SKILL.md` enters as one message and **stays for the rest
   of the session**. Claude Code does not re-read the file on later turns.
3. **Never automatic:** every other file in the directory. Only read if the body references it.

Re-invocation with identical rendered content appends a short "already loaded" note rather than a
second copy (≥2.1.202). Auto-compaction re-attaches the most recent invocation of each skill, first
5000 tokens each, **25 000-token combined budget**, filled most-recent-first.

Docs recommend keeping `SKILL.md` **under 500 lines**. ccstack should show a line count and a
listing-cost estimate per skill — `/doctor` already estimates the aggregate.

---

## 5. Arguments, substitutions, and slash-command unification

**Custom commands have been merged into skills.** `.claude/commands/deploy.md` and
`.claude/skills/deploy/SKILL.md` both produce `/deploy` and support the same frontmatter. Commands
still work; skills add supporting files, invocation control, and auto-loading. ccstack should
present `commands/` files as **legacy-format skills in the same list**, with a one-click
"convert to skill directory" action, not as a separate surface.

Invocation-name derivation (the frontmatter `name` is a red herring in 4 of 5 cases):

| Location | Name comes from |
|---|---|
| `~/.claude/skills/<d>/SKILL.md`, `.claude/skills/<d>/SKILL.md` | directory name `<d>` |
| nested `.claude/skills/<d>/`, on collision | `<subdir-path>:<d>` |
| `.claude/commands/<f>.md` | file name `<f>` |
| plugin `skills/<d>/SKILL.md` | `<plugin>:<d>` |
| **plugin root `SKILL.md`** | **frontmatter `name`**, falling back to the plugin directory name |

Substitutions available in the body:

| Token | Meaning |
|---|---|
| `$ARGUMENTS` | full argument string as typed. If absent from the body, Claude Code appends `ARGUMENTS: <value>` to the content |
| `$ARGUMENTS[N]` / `$N` | 0-based positional; shell-style quoting, so `/s "a b" c` gives `$0="a b"`, `$1="c"` |
| `$name` | named arg declared in the `arguments` frontmatter list |
| `${CLAUDE_SESSION_ID}` | session ID |
| `${CLAUDE_EFFORT}` | `low`…`max` (ultracode reports as `xhigh`) |
| `${CLAUDE_SKILL_DIR}` | directory holding this `SKILL.md`. For plugin skills, the **skill subdirectory**, not the plugin root |
| `${CLAUDE_PROJECT_DIR}` | project root. ≥2.1.196. Also expands inside `allowed-tools` |

Escaping: `\$1.00` yields a literal `$1.00`. An unmatched `$2` stays verbatim; an unmatched
**named** placeholder expands to empty string. Unset indexed vs named args behave differently —
ccstack's preview renderer must model both.

Skill stacking: `/code-review /fix-issue 123` loads both and passes `123` to each (≥2.1.199).
Expansion covers the first skill plus up to five more, and stops at the first non-inline-skill
token (a `context: fork` skill or `/loop` terminates the run).

**Dynamic context injection.** `` !`cmd` `` runs *before* Claude sees the content, and the output
replaces the placeholder. Multi-line form uses a ` ```! ` fenced block. The inline form is only
recognised when `!` starts a line or follows whitespace — `` KEY=!`cmd` `` stays literal.
Substitution runs **once**; emitted output is not rescanned. Disable fleet-wide with
`"disableSkillShellExecution": true` (bundled and managed skills exempt).

> **Security note for ccstack.** Any skill body may contain `` !`cmd` ``, and `allowed-tools` can
> grant itself broad permissions the moment the skill is invoked. A "preview" pane that renders a
> skill must render it as **inert text** — never execute injections to show the user what they'd
> get. Project skills only get their `allowed-tools` grant after workspace trust is accepted; the
> UI should show trust state alongside any skill declaring `allowed-tools`.

---

## 6. Real harvested examples

### 6.1 Example A — the gnarly one: block scalar + four dead keys

`/Users/maverick/.claude/skills/autoplan/SKILL.md`

```yaml
---
name: autoplan
preamble-tier: 3
version: 1.0.0
description: |
  Auto-review pipeline — reads the full CEO, design, eng, and DX review skills from disk
  and runs them sequentially with auto-decisions using 6 decision principles. Surfaces
  taste decisions (close approaches, borderline scope, codex disagreements) at a final
  approval gate. One command, fully reviewed plan out.
  Use when asked to "auto review", "autoplan", "run all reviews", "review this plan
  automatically", or "make the decisions for me".
  Proactively suggest when the user has a plan file and wants to run the full review
  gauntlet without answering 15-30 intermediate questions. (gstack)
  Voice triggers (speech-to-text aliases): "auto plan", "automatic review".
benefits-from: [office-hours]
triggers:
  - run all reviews
  - automatic review pipeline
  - auto plan review
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - WebSearch
  - AskUserQuestion
---
<!-- AUTO-GENERATED from SKILL.md.tmpl — do not edit directly -->
<!-- Regenerate: bun run gen:skill-docs -->
```

Every hazard in one file:

- **Multiline `|` block scalar `description`** (~62% of the corpus). Line breaks are semantic; the
  em-dash and curly quotes are non-ASCII; the trailing `(gstack)` and "Voice triggers" lines are
  part of the description value, not separate keys.
- `preamble-tier`, `benefits-from`, `triggers` — **all inert**, none in the binary's key list.
- `version` — in the binary schema, absent from public docs.
- `allowed-tools` as a **YAML list**, though the docs' examples show a space-separated string. Both
  parse. **ccstack must not normalise one into the other.**
- The body opens with an HTML comment saying *do not edit directly — regenerate from a template*.
  ccstack should detect `AUTO-GENERATED` / `do not edit` markers in the first ~5 body lines and
  **warn before allowing an edit**, since the next generator run will silently revert it.

### 6.2 Example B — functional frontmatter hooks (real and load-bearing)

`/Users/maverick/.claude/skills/careful/SKILL.md`

```yaml
---
name: careful
version: 0.1.0
description: |
  Safety guardrails for destructive commands. Warns before rm -rf, DROP TABLE,
  force-push, git reset --hard, kubectl delete, and similar destructive operations.
  User can override each warning. Use when touching prod, debugging live systems,
  or working in a shared environment. Use when asked to "be careful", "safety mode",
  "prod mode", or "careful mode". (gstack)
triggers:
  - be careful
  - warn before destructive
  - safety mode
allowed-tools:
  - Bash
  - Read
hooks:
  PreToolUse:
    - matcher: "Bash"
      hooks:
        - type: command
          command: "bash ${CLAUDE_SKILL_DIR}/bin/check-careful.sh"
          statusMessage: "Checking for destructive commands..."
---
```

Notes: a **three-level-deep nested structure** inside frontmatter — a naive flat key/value parser
mangles it. `${CLAUDE_SKILL_DIR}` in a hook command is the correct portable idiom. `statusMessage`
is a hook-entry field, not a skill field. The skill's whole value is this hook, so a ccstack toggle
that disables it silently removes a **safety guardrail** — that consequence must be surfaced, not
just "skill disabled".

### 6.3 Example C — a shipped bug in an official Anthropic plugin

`/Users/maverick/.claude/plugins/cache/claude-plugins-official/claude-code-setup/1.0.0/skills/claude-automation-recommender/SKILL.md`
declares `tools: Read, Glob, Grep, Bash`. `tools` is an **agent** field; the skill field is
`allowed-tools`. It is silently ignored — the skill gets no pre-approval. ccstack should flag
`tools` on a skill as a likely typo for `allowed-tools`, **suggest** the fix, and never auto-apply
it to a plugin-cache file (see [§8.3](#83-plugin-cache-files-are-not-yours)).

---

## 7. How ccstack must READ a skill

**Parse strategy.** Use the same frontmatter regex Claude Code uses. Both variants appear verbatim
in the 2.1.215 binary:

```
^---\s*\n([\s\S]*?)---\s*\n?
^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)
```

Note the second form's explicit `\r?\n` and trailing-tab tolerance — Claude Code accepts CRLF and
trailing whitespace on the fence lines. Match that exactly; a stricter regex will make ccstack
report skills as broken that Claude Code loads fine.

Then run the captured block through a **real YAML 1.2 parser** (`yaml` npm package). Never
line-regex the block: ~62% of descriptions are block scalars and `hooks` nests three levels.

**Pitfalls, each observed or confirmed in this corpus:**

| Pitfall | Reality | ccstack requirement |
|---|---|---|
| Block scalars | `\|` used in 62% of descriptions; `>` also valid | preserve the scalar style on round-trip; never reflow into a single line |
| CRLF | 0 files locally, but the binary's regex explicitly tolerates it | detect and preserve the file's dominant line ending |
| Unicode | em-dashes, curly quotes, emoji common in descriptions | read/write UTF-8 without BOM; never escape non-ASCII on write |
| Missing frontmatter | 0 locally | **must not crash.** Docs: malformed YAML ⇒ Claude Code loads the body with *empty metadata*, so `/name` still works with no description. Mirror that: show the skill as valid-but-undescribed, flagged |
| `name` ≠ dirname | 1 real case: `~/.claude/skills/connect-chrome/SKILL.md` declares `name: open-gstack-browser` | **the invocation name is `connect-chrome`.** Display the dirname as the command, the `name` as the label, and flag the divergence — users read `name` and get it wrong |
| Blank line before closing `---` | seen in the agent corpus (`ce-correctness-reviewer.md`) | tolerate; preserve |
| Symlinked skill dirs | 4 live (§1.2) | dedupe on `realpath`; show link target |
| Skills-dir plugins | none yet, `plugin init` creates them | probe `.claude-plugin/plugin.json` before classifying |
| Duplicate `name` across a tree | possible | remember: for skills the **directory** decides identity, so duplicate `name` values are harmless — unlike agents |
| Empty/whitespace `description` | — | falls back to the body's first paragraph; ccstack should show the effective value, not blank |

**Do not shell out to `claude` to enumerate skills.** There is no `claude skills --json`
(`claude agents --json` exists and returns *running sessions*, not definitions — verified). Scan the
filesystem.

---

## 8. How ccstack must WRITE a skill

### 8.1 Round-trip preservation is mandatory

The corpus is full of hand-authored and generator-authored YAML. A naive
`yaml.parse` → mutate → `yaml.stringify` will:

- reorder keys alphabetically or by insertion,
- collapse `|` block scalars into quoted one-liners,
- convert YAML lists into flow sequences (`[Bash, Read]`),
- **strip comments**,
- re-quote strings that didn't need quoting.

Any of these produces a diff of dozens of lines for a one-field edit, which destroys the value of
git-based undo (a locked architectural decision).

**Requirement: use `yaml`'s Document API** (`yaml.parseDocument` → mutate nodes → `doc.toString()`),
which preserves key order, comments, scalar styles, and flow-vs-block collection style. Verify with
a round-trip test: **parse-and-restringify every one of the 195 corpus files unchanged, byte for
byte**, as a golden-fixture test in the foundation unit. Files that cannot round-trip byte-exactly
are opened **read-only** in the UI, with the raw editor offered instead.

### 8.2 Must never be reformatted

- The **body** below the closing `---`. Never touch it during a frontmatter-only edit — it contains
  `` !`cmd` `` injections, `$ARGUMENTS`, fenced blocks, and `${CLAUDE_SKILL_DIR}` paths whose exact
  bytes matter.
- Unknown keys (§3) — preserve position and value.
- `allowed-tools` string-vs-list form; `description` scalar style; trailing newline presence; line
  endings; `created_by` / `improved_by` provenance keys.

### 8.3 Plugin-cache files are not yours

Anything under `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/` is **derived state**,
overwritten on `claude plugin update`. ccstack must open plugin skills **read-only** and offer only
"Adopt into truth repo" (copy into ccstack's `plugins/` and enable the local marketplace) — never an
in-place edit. This matches the locked architecture.

### 8.4 Atomic write

Write to a temp file **in the same directory** (same filesystem, so `rename` is atomic), `fsync`,
then `rename` over the target. Preserve the original mode bits. Never truncate-then-write: a crash
mid-write leaves a skill Claude Code will load with empty metadata, and the live watcher fires on
partial content. Given the live watcher (§1.5), a partial write is **immediately visible to every
running session**.

Before writing, **re-stat the file** and compare mtime+size against what was read. The watcher means
a user or another tool may have changed it since; a silent clobber of a skill is exactly the
"killed-commit near-miss" class of failure. Prompt on conflict.

---

## 9. Enable/disable mechanics

### 9.1 There IS a native per-skill toggle in 2.1.215 — `skillOverrides`

**This corrects the locked constraint in `HANDOVER.md` and `cc-surface-facts.md` §2, both of which
state there is no native per-skill toggle.** As of 2.1.215 there is, and ccstack should use it as
the primary mechanism.

`skillOverrides` is a settings key mapping skill name → visibility state. Confirmed live in the
2.1.215 binary, including its error strings:

```
"<skill> is disabled via skillOverrides. Remove the override from your settings to run it."
"<skill> is disabled via skillOverrides. Re-enable it in /skills or remove the override from your settings to run it."
```

| Value | Listed to Claude | In `/` menu |
|---|---|---|
| `"on"` (or absent) | name + description | yes |
| `"name-only"` | name only | yes |
| `"user-invocable-only"` | hidden | yes |
| `"off"` | hidden | hidden |

```json
{ "skillOverrides": { "legacy-context": "name-only", "deploy": "off" } }
```

Properties that make this the right primitive for ccstack:

- **Non-destructive** — the file is never moved or edited. Fully reversible.
- **Per-scope** — it's an ordinary settings key, so it works in `~/.claude/settings.json`,
  `.claude/settings.json`, and `.claude/settings.local.json`, giving genuine per-scope toggles.
- **Native UI parity** — the `/skills` menu writes it (Space cycles state, Enter saves to
  `.claude/settings.local.json`). ccstack writing the same key stays consistent with the TUI.
- `"off"` also hides the skill from Remote Control and Agent SDK command lists (≥2.1.199).
- **Native limitation: plugin-sourced skills are not affected by `skillOverrides`.** ccstack can
  opt one into control without editing the marketplace cache: it snapshots the plugin under its
  own managed directory and exposes a same-name personal shadow, which Claude's definition
  precedence selects before the plugin. The ordinary four-state override then applies. A marker
  makes the fallback reversible, and an existing personal collision is never overwritten.

The user's `~/.claude/settings.json` currently has **no `skillOverrides` key** — ccstack will be
creating it. Note it is *not* array-merged across scopes; it's an object, so verify merge semantics
against the settings doc before relying on cross-scope composition.

### 9.2 The `skills-disabled/` move strategy — fallback only

Moving `~/.claude/skills/<name>/` → `~/.claude/skills-disabled/<name>/` works because discovery is
directory-scan-based, and `skills-disabled` is not a scanned location. **No such directory exists on
this machine today.** Risks, all real:

- **Not atomic across the watcher.** A move is observed as delete-then-create; a session may briefly
  see neither.
- **Breaks relative paths.** Any `${CLAUDE_SKILL_DIR}`-relative script keeps working (the dir moves
  intact), but anything referencing `~/.claude/skills/<name>/...` by absolute path — as gstack's own
  preamble does, e.g. `~/.claude/skills/gstack/bin/gstack-update-check` — **breaks**. Several corpus
  skills do exactly this.
- **Symlinked skills** (§1.2): moves the link; a reinstall of the owning tool recreates it, silently
  re-enabling.
- **Loses git identity** if the skills dir is version-controlled: shows as a delete + add.
- **Invisible to Claude Code's own UI** — `/skills` won't show it as disabled, it just vanishes,
  which contradicts the honest-constraints principle.

**Recommendation: default to `skillOverrides`; offer the move only for the case it uniquely solves**
(fully removing a skill from the listing budget, since even `"off"` skills still occupy a name slot
in the listing). Label it clearly as destructive-ish and make it reversible from the UI.

### 9.3 Other levers

| Lever | Scope | Notes |
|---|---|---|
| `disableBundledSkills` | settings | hides bundled skills. **Present in 2.1.215.** `/doctor` is exempt (≥2.1.205); hide it via `DISABLE_DOCTOR_COMMAND` or `skillOverrides: {"doctor":"off"}` |
| `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS` | env | env equivalent of the above; confirmed in the binary |
| `permissions.deny: ["Skill"]` | settings | kills *all* model skill invocation |
| `permissions.deny: ["Skill(deploy *)"]` | settings | per-skill model-invocation denial. `Skill(name)` exact, `Skill(name *)` prefix |
| `disableSkillShellExecution` | settings | neuters `` !`cmd` `` for user/project/plugin/added-dir skills. Bundled + managed exempt. Best set in managed settings |
| `--disable-slash-commands` | CLI | disables all skills for the session; **also stops the agents/skills watchers** |
| `disable-model-invocation` / `user-invocable` | frontmatter | requires editing the file — least preferable, since it mutates content the user may not own |

---

## 10. Version caveats (2.1.215 baseline)

| Feature | Requires | Status here |
|---|---|---|
| Directory-qualified nested skills (`apps/web:deploy`) | 2.1.203 | available |
| `${CLAUDE_PROJECT_DIR}` in body and `allowed-tools` | 2.1.196 | available |
| `disable-model-invocation` blocks scheduled tasks | 2.1.196 | available |
| Skill stacking `/a /b args` | 2.1.199 | available |
| `skillOverrides: "off"` hides from Remote Control / SDK | 2.1.199 | available |
| Re-invocation dedupe (no duplicate content copy) | 2.1.202 | available |
| `/doctor` exempt from `disableBundledSkills` | 2.1.205 | available |
| `/context` Skills row reflects post-budget size | 2.1.196 | available |
| `/run`, `/verify`, `/run-skill-generator` bundled | 2.1.145 | available |

---

## 11. Doc-vs-reality discrepancies

Loud section, as requested. Each item changes how ccstack must be built.

1. **The handover's "NO native per-skill toggle" is false for 2.1.215.** `skillOverrides` exists,
   is per-scope, is non-destructive, and has a native `/skills` UI that writes it. The spec's
   `skills-disabled/` move strategy should be demoted to a fallback. **Highest-impact finding.**

2. **Skill precedence is inverted relative to settings precedence.** Skills: managed > personal >
   project. Settings: managed > project-local > project > personal. One resolver cannot serve both.

3. **Skills and sub-agents use opposite precedence, in adjacent official docs.** The skills page
   says personal overrides project; the sub-agents page's priority table puts `.claude/agents/`
   (project, priority 3) *above* `~/.claude/agents/` (user, priority 4). Both cannot reflect one
   coherent model. **ccstack must verify each surface empirically rather than generalising**, and
   should present provenance ("this is the definition that wins, from <path>") rather than asserting
   a rule it hasn't tested.

4. **`cc-surface-facts.md` §8 is wrong: skills do NOT need `/reload-plugins`.** Plain `SKILL.md`
   text edits are live within the session. Only skills-dir plugins' non-skill components need it.
   The effect-status chip must say "live" for the common case — this is the single most visible
   correctness detail in the Skills screen.

5. **`cc-surface-facts.md` §2's frontmatter list is badly incomplete** — it names 4 fields; there
   are 19 documented plus 3 official-undocumented.

6. **Three official keys are undocumented publicly**: `created_by`, `improved_by`,
   `hide-from-slash-command-tool`. Preserve, never author.

7. **Two more official keys are documented only for plugins but accepted on skills**: `metadata`
   (61 files) and `compatibility` (16 files), plus `license`. Inert on skills, but they are in the
   parser's key list, so they are *not* junk and must not be flagged as errors.

8. **`version` is in the binary's schema but absent from the public frontmatter table** — 47 corpus
   files set it. Treat as accepted-and-inert.

9. **`disallowed-tools` has a documented alias**: the binary calls `disallowedTools` the
   "canonical (normalized) alias". Both spellings parse; ccstack must accept both and preserve
   whichever the file uses.

10. **`effort` accepts an integer**, per the binary's own description — the public docs list only
    the named levels.

11. **`shell` defaults to bash "regardless of platform"** (binary), which the public docs' Windows
    framing obscures.

12. **~⅓ of in-the-wild keys are inert** (`triggers` 47, `preamble-tier` 35, `gbrain` 6,
    `benefits-from` 4, `interactive` 4, `ce_platforms` 1). A validating editor that "cleans up"
    these would break gstack's generator. Preserve-and-label, never fix.

13. **An official Anthropic plugin ships a wrong key** (`tools` instead of `allowed-tools`,
    §6.3). Real-world data is dirty; the reader must be lenient.

14. **`name` ≠ directory name in a live personal skill** (`connect-chrome` declares
    `name: open-gstack-browser`) and the *directory* wins. Any UI keying off `name` mislabels the
    command.

15. **Symlinked skill directories are live here** (4 of 53) and write-through mutates a different
    repo. Untracked by the spec so far.

16. **There is no `claude skills --json`.** `claude agents --json` returns running *sessions*, not
    definitions. Filesystem scanning is the only enumeration path.

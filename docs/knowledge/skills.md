# Skills

> Reusable instruction packages Claude invokes by name · **Editable config** · **live**

## What it is

A skill is a folder with a `SKILL.md` at its root — a description plus instructions Claude loads
when the skill is relevant, or when you invoke it as a slash command (`/skill-name`). Skills are
the single most numerous surface: **53 personal + 121 from plugins = 174** on this machine.

Skills and slash commands are the same mechanism in 2.1.215; `commands/` is the legacy form (see
[commands](commands.md)).

## Where it lives

| Scope | Location |
|---|---|
| User (global) | `~/.claude/skills/<name>/SKILL.md` |
| Project | `.claude/skills/<name>/SKILL.md` |
| Plugin | `<plugin>/skills/<name>/SKILL.md` — namespaced `/plugin:skill` |

A skill directory can carry supporting files (`references/`, scripts) loaded on demand —
progressive disclosure, so the `SKILL.md` stays small.

## Configuration

`SKILL.md` is YAML frontmatter + a markdown body. Documented frontmatter:

| Field | Meaning |
|---|---|
| `name` | invocation name (should match the directory) |
| `description` | how Claude decides to invoke it |
| `disable-model-invocation` | manual-only; Claude won't auto-invoke |
| `tools` | restrict which tools the skill may use |
| `model` | model override for the skill |

`$ARGUMENTS` is substituted from slash-command input. **Observed-in-the-wild but undocumented**
keys exist and must be preserved on round-trip — e.g. `preamble-tier`, `version` (the owner's
`autoplan` carries both).

## How ccstack handles it

- **Tier:** Editable config.
- **Effect timing:** **live** — `skillOverrides` is a settings key and settings are watched. (The
  old render said `/reload-plugins`; that predates the finding and is wrong — D4, D1.)
- **Toggle:** **`skillOverrides`** — a settings key mapping skill name → one of four states
  (`on` / `name-only` / `user-invocable-only` / `off`), per scope. This **corrected a "locked"
  assumption** that no per-skill toggle existed (D1). It does **not** reach plugin skills.
- **Reads:** the scanner walks all three scopes, resolves the effective `skillOverrides` state
  through the merge engine with per-tier provenance.
- **Writes:** the toggle and the editor write through W1's dry-run → apply. CRUD
  (create/delete/rename) is scoped to personal/project skills only.

## Honest constraints

- **Plugin skills cannot be toggled here.** `skillOverrides` doesn't reach into plugins — the only
  levers are disabling the whole plugin or "adopt into truth repo". ccstack shows no control for
  them (not a disabled one — a disabled control is unreachable by keyboard/AT, so it is a lie by
  omission). The source chip says why.
- **Namespaced names collide visually.** 121 of 174 share a `plugin:` prefix, so end-truncation
  makes them indistinguishable — ccstack middle-truncates.
- **Renaming a skill with a `skillOverrides` entry orphans the key** (it is name-keyed). ccstack
  warns before the rename.
- **Symlinked skill directories** exist on this machine and must be handled (dedup on real path).
- A real setup issue this surfaced: `connect-chrome`'s frontmatter `name` diverges from its
  directory — flagged in the UI.

## Build status

**Built.** The only fully-built surface. Read model with source sections, the 4-state toggle,
skill CRUD, and the in-sidebar editor (Pierre-style chrome, textarea, byte-faithful round-trip)
all shipped and verified. Open item: `Enter` focus desync (`docs/bugs/w5-enter-focus-desync.md`).

## Source

`docs/formats/skills.md` (§9.1 `skillOverrides`, §1 precedence). Decisions D1 (4-state toggle),
D4 (live effect), D9–D11 (sidebar/editor). Bug: `w1-reformat-defect.md`, `w5-enter-focus-desync.md`.

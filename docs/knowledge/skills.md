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

### Real on-disk example (`~/.claude/skills/autoplan/SKILL.md`, redacted to structure)

```yaml
---
name: autoplan
preamble-tier: 3          # undocumented — not in the schema, preserved verbatim
version: 1.0.0            # undocumented
description: |
  Auto-review pipeline — reads the full CEO, design, eng, and DX review skills…
---

# Autoplan
…markdown body…
```

## How the data is structured and exposed

ccstack does **not** hand the raw file to the client. The scanner produces a typed read model,
resolves the effective override through the merge engine, and exposes it as JSON.

### Server read model — `app/server/src/core/skills.ts`

```ts
// The 4 states skillOverrides can hold (skills.md §9.1)
type SkillOverrideState = "on" | "name-only" | "user-invocable-only" | "off";

// One row per settings tier that participated, so the UI can show provenance —
// not just the winner but every tier's own value.
interface SkillOverrideTierEntry {
  source: ProvenanceSource;              // userSettings | projectSettings | localSettings | …
  value: SkillOverrideState | undefined; // what THIS tier defines for this skill (may be unset)
  isWinner: boolean;                     // did this tier win the merge?
}

interface EffectiveSkillOverride {
  state: SkillOverrideState;             // the resolved value
  winningSource: ProvenanceSource | undefined;
  contributingSources: ProvenanceSource[];
  perTier: SkillOverrideTierEntry[];     // the full precedence chain, ordered high→low
}

// The list item the API returns, one per skill
interface SkillListItem {
  surface: Surface<"EditableConfig">;    // path, realPath, isSymlink, scope, tier, kind — from F3
  invocationName: string;                // dir name, except a plugin-root SKILL.md where frontmatter name wins
  source: SkillSource;                   // { kind: "personal" | "project" | "plugin", pluginName? }
  frontmatter: SkillFrontmatterView;     // parsed fields + nameDivergesFromDirectory flag; unknown keys retained
  override: EffectiveSkillOverride | undefined;  // undefined for plugin skills — they aren't reachable
  isPluginSkill: boolean;
  pluginControl?: PluginSkillControl;    // how a plugin skill is currently sourced
}
```

### HTTP surface — `app/server/src/index.ts`

| Route | Purpose |
|---|---|
| `GET /api/skills` | `{ skills: SkillListItem[] }` — the full list |
| `GET /api/skills/:id/content` | raw `SKILL.md` text for the editor/peek (`:id` is the URL-encoded file path) |
| `POST /api/skills/:id/content/diff` | dry-run: proposed text → a `Diff`, no disk write |
| `POST /api/skills/:id/content/apply` | apply an approved `Diff` atomically |
| `POST /api/skills/:id/skill-override/diff` · `/apply` | toggle a state through W1 |
| `POST /api/skills` · `DELETE` · `/rename/diff` | create / delete / rename (personal+project only) |

Real API record (personal skill, abbreviated):

```json
{
  "surface": { "tier": "EditableConfig", "kind": "skill", "scope": "user",
               "path": "/Users/maverick/.claude/skills/autoplan/SKILL.md", "isSymlink": false },
  "invocationName": "autoplan",
  "source": { "kind": "personal" },
  "override": { "state": "on", "winningSource": null, "contributingSources": [],
                "perTier": [ { "source": "userSettings", "isWinner": false } ] },
  "isPluginSkill": false
}
```

Plugin skills carry `override: null` and `isPluginSkill: true` — the encoding of "exists but not
controllable here", which is why the row shows no toggle rather than a disabled one.

### On-disk → effective resolution

`skillOverrides` is an **open map**, so it deep-merges per key across scopes: the winning value for
a given skill is whichever highest-precedence tier's own `skillOverrides` object defines that name
— not simply the highest tier overall, since a higher tier may leave the name unset. `perTier`
records the full walk so provenance is exact.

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

**Built.** The read model, source tables, four-state controls, source-level controls, CRUD,
rendered Markdown, and syntax-highlighted editor all ship across Global and Project scopes.
Plugin-skill state uses reversible ccstack-managed shadows without mutating the plugin cache.
The earlier Enter/focus defect is fixed and covered by the focus-resolution regression tests
(`docs/bugs/w5-enter-focus-desync.md`).

## Source

`docs/formats/skills.md` (§9.1 `skillOverrides`, §1 precedence). Decisions D1 (4-state toggle),
D4 (live effect), D9–D11 (sidebar/editor). Bug: `w1-reformat-defect.md`, `w5-enter-focus-desync.md`.

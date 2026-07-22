# Output styles

> Markdown files that rewrite the system prompt Claude runs under · **Editable config** · **`/clear` or new session**

## What it is

An output style is a single Markdown file — YAML frontmatter + a body that is **appended to the
end of the system prompt**. It changes *how Claude responds*, not what it knows. The load-bearing
fact: a custom style **removes Claude Code's built-in software-engineering instructions** unless
`keep-coding-instructions: true`. That is the highest-impact single edit the whole app can make —
a one-line settings key silently turns "Claude that knows how to write code" into "Claude that is a
writing assistant" — and it is invisible from the CLI.

Four built-ins ship: **Default**, **Proactive**, **Explanatory**, **Learning**. Only *custom*
styles can drop the coding instructions; all three non-Default built-ins carry
`keepCodingInstructions: true`, and Default is not a file at all (it is the "no style" branch,
which also keeps them).

## Where it lives

| Scope | Path |
|---|---|
| Managed policy | `<managed-settings-dir>/.claude/output-styles/` (macOS `/Library/Application Support/ClaudeCode/`) |
| User | `~/.claude/output-styles/` |
| Project | `<repo>/.claude/output-styles/` |
| Nested project | any `.claude/output-styles/` between cwd and repo root (≥ 2.1.178) |
| Plugin | `<plugin>/output-styles/`, or the plugin's `outputStyles` manifest path(s) |

Selection is a settings key — `outputStyle` — resolved through the merge chain. **Nested collision
rule (≥ 2.1.178):** the style closest to the working directory wins — the *opposite* of the skills
personal-beats-project rule, so the two cannot share a resolver.

**No local corpus on this machine.** `~/.claude/output-styles/` does not exist, and the brief's
named example source (`claude-code-analysis/setup/output-styles/`) holds only a `.gitignore`. Every
example below is quoted from the official docs or written-and-executed in a `CLAUDE_CONFIG_DIR`
sandbox — never a fabricated "found" file.

## Configuration

Frontmatter — full field list:

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | string | filename slug | **The selection key** — see the trap below |
| `description` | string | none | Shown in the `/config` picker |
| `keep-coding-instructions` | boolean | `false` | Keep the built-in SWE instructions |
| `force-for-plugin` | boolean | `false` | **Plugin styles only.** Auto-applies whenever the plugin is enabled, overriding the user's `outputStyle`; first-loaded wins if several set it |

The parsed internal record is `{ name, description, prompt, source, baseDir, keepCodingInstructions }`
where `prompt` is the trimmed Markdown body and `source` ∈ `built-in | user | project | plugin`
(note the kebab→camel mapping). Unknown frontmatter keys are tolerated and **must be preserved
byte-faithfully** — never round-trip through a typed struct. Files over **1 MiB are skipped**
(`_rd = 1048576` in the loader), as are non-regular files.

**The selection-key trap (the single most important finding).** `outputStyle` matches the
frontmatter `name`, **not** the filename, and a miss is **silent** — Claude just runs as Default,
no error, no warning. Once `name` is set the filename slug stops resolving. Matching is
case-sensitive and exact:

```markdown
---
name: Sandbox Probe
description: probe style
---
You must begin EVERY reply with the literal token ZZPROBE.
```

| `outputStyle` value | Result |
|---|---|
| `"Sandbox Probe"` (the `name`) | **applied** |
| `"probe"` (the filename slug) | silently ignored |
| `"explanatory"` (lowercase built-in) | silently ignored — case-sensitive |

## How the data is structured and exposed

### On-disk shape

A directory of `*.md` files, one per style, each frontmatter + body. There is no index file; the
set is the directory listing at each scope, unioned with the built-ins and every enabled plugin's
resolved `outputStyles` path(s).

### ccstack's type model

The scanner classifies each file as a `Surface` (`app/server/src/core/surface.ts`):

```ts
kind: "output-style"        // SurfaceKind
tier: "EditableConfig"      // SURFACE_TIER["output-style"]
```

Because the tier is `EditableConfig`, an output-style surface *can* be passed to
`writeSurfaceFile` — style files are ccstack-owned and safe to write. The read-model record the
format doc specifies (not yet built) is
`{ selectionName, description, keepCodingInstructions, forceForPlugin, source, path, rawBody, unknownKeys }`,
where `selectionName = frontmatter.name ?? basename(file, ".md")` **and stores which of the two it
came from** — because the filename is a valid key only when `name` is absent.

The active-style selection is a **settings key** (`outputStyle`), so it resolves through the
effective-config engine (`app/server/src/core/effective-config.ts`) as a `scalar-override` key:
the highest-precedence tier that defines `outputStyle` wins outright, carrying a `winningSource`
from `ProvenanceSource` (`userSettings` / `projectSettings` / `localSettings` / …). A plugin style
with `force-for-plugin` overrides that resolved value.

### HTTP surface

**None yet.** The only routes wired in `app/server/src/index.ts` are the Skills routes; there is no
`/api/output-styles`. When built, it would follow the Skills pattern: a `GET` list returning
`Surface<"EditableConfig">` records, and content edit / selection writes as a two-step
`POST .../diff` → `POST .../apply` through W1's dry-run engine (the `Diff` shape in
`app/server/src/core/diff.ts`).

## How ccstack handles it

- **Tier:** Editable config — style files are plain files in the truth repo, no live-process races.
- **Effect timing:** **`/clear` or new session.** `outputStyle` is read once when the system prompt
  is built at session start (`settings.md` §3.13 read-once → `/clear`). It is *not* live-watched —
  contrast `statusLine` and `theme`, which are live. ccstack's copy must say `/clear`, never
  "applies immediately".
- **Toggle / select:** write the `outputStyle` string into a ccstack-owned settings file at the
  user's chosen scope, from a **picker** populated by discovery — never a free-text box (the match
  is exact and case-sensitive).
- **Reads:** scan all scopes + plugin paths, parse frontmatter only for identity, skip >1 MiB and
  non-regular files, then resolve the active style by exact case-sensitive match over built-ins +
  discovered files, honouring `force-for-plugin`.
- **Writes:** style files are safe to write byte-faithfully. Renaming is the dangerous edit — see
  constraints.

## Honest constraints

- **Silent selection failures are the whole reason this is a ccstack surface.** Three first-class
  drift checks, all invisible from the CLI: `outputStyle` names a style that does not exist (inert
  config); `outputStyle` names a **filename slug** of a style that declares a different `name` (the
  single likeliest user mistake); two styles at one scope declaring the same `name`; a plugin style
  with `force-for-plugin` silently overriding the user's setting.
- **Renaming a style breaks every settings file that selects it.** Changing frontmatter `name`
  silently invalidates the `outputStyle` key everywhere. ccstack must offer to rewrite `outputStyle`
  in every scope that referenced the old name, or refuse the rename.
- **Never write plugin-provided styles in place** — they live under `~/.claude/plugins/` and are
  overwritten on plugin update. Adopt into the truth repo first (same rule as skills/agents).
- **`keep-coding-instructions` deserves prominence.** It is the difference between a coding Claude
  and a writing Claude, and it is easy to misread the docs as "non-Default built-ins drop coding
  instructions" — they do not.
- **Composition, not replacement.** A custom style with `keep-coding-instructions: false` still
  gets CLAUDE.md (a user message, not part of the system prompt) and still composes with
  `--append-system-prompt`. Output styles apply to the **main conversation only** — subagents run
  their own prompt; only a *fork* inherits the parent's.
- **`/output-style` was removed in v2.1.91** (deprecated 2.1.73). Don't reference it in UI copy; use
  `/config` → Output style.

## Build status

**Researched, not built.** No `/api/output-styles` route, no screen. Only Skills is built. The
surface must handle "supported but empty" as a first-class state (no `output-styles/` dir exists
here) — an empty list with an explanation and a create action, never a blank panel
(surface-inventory §3.3).

## Source

`docs/formats/output-styles.md` (§4 the selection-key trap, §5 built-ins, §6 effect timing, §9–§10
read/write). Cross-refs: `surface-inventory.md` §2.2b (tier), decisions D4 (live vs read-once
honesty), `settings.md` §3.7/§3.13 (`outputStyle` key + reload class).

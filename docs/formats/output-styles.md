# Format reference — Output styles (`output-styles/*.md`)

> Validated against **Claude Code 2.1.215** (`~/.local/share/claude/versions/2.1.215`, a 247 MB
> compiled Bun executable — schema strings extracted with `strings -a`). Behavioural claims were
> tested in a throwaway sandbox isolated with `CLAUDE_CONFIG_DIR`
> (technique: `merge-semantics-tests.md` §1); the user's live config was proven byte-identical
> before and after. Where docs and reality disagree, reality wins and is called out in
> [§8 Doc-vs-reality](#8-doc-vs-reality).
>
> **No local corpus.** `~/.claude/output-styles/` does not exist on this machine, and
> `/Users/maverick/code/projects/claude-code-analysis/setup/output-styles/` — named in the brief as
> the example source — contains **only a `.gitignore`**, no `.md` files. Every custom-style example
> below is either quoted from the official docs or one **I wrote and executed in the sandbox**, and
> is labelled as such. Nothing here is an invented "found" example.
>
> Primary source: <https://code.claude.com/docs/en/output-styles>

---

## 1. What an output style actually is

A single Markdown file: YAML frontmatter + a body that is **appended to the end of the system
prompt**. It changes *how Claude responds*, not what it knows.

The load-bearing detail for ccstack: a custom style **removes Claude Code's built-in software
engineering instructions** unless `keep-coding-instructions: true`. That is a destructive-feeling
edit to the system prompt made from a one-line settings key, and it is invisible in the CLI. This
is a good ccstack surface.

Confirmed in the binary — the system-prompt assembler branches on exactly this flag:

```js
c === null || c.keepCodingInstructions === !0 ? jW_() : null
```

where `c` is the resolved style and `jW_()` is the coding-instructions section. Note `c === null`
(no style) also yields the coding instructions — i.e. **Default = coding instructions on**.

## 2. Locations and precedence

| Scope | Path | Confidence |
|---|---|---|
| Managed policy | `<managed-settings-dir>/.claude/output-styles/` (macOS: `/Library/Application Support/ClaudeCode/`) | High (docs) |
| User | `~/.claude/output-styles/` | High (docs + binary path list) |
| Project | `<repo>/.claude/output-styles/` | High (docs) |
| Nested project | any `.claude/output-styles/` between cwd and repo root | High (docs; ≥ 2.1.178) |
| Plugin | `<plugin>/output-styles/` | High (binary: plugin loader reads `output-styles`) |

The user-scope path is confirmed in the binary's own directory inventory, alongside the other
config dirs:

```
"shell-snapshots","session-env","plugins","hooks","skills","workflows","commands",
"agents","routines","rules","output-styles","scheduled_tasks.json",...
```

Plugins may also point elsewhere via an `outputStyles` manifest field (array or string), which the
loader resolves relative to the plugin root and can **append to or replace** the default
`output-styles/` path — same pattern as `skills`/`agents` (see `plugins.md`).

**Nested collision rule (≥ 2.1.178):** when several nested `.claude/output-styles/` define the same
style name, the one **closest to the working directory** wins. Note this is the *opposite* of the
skills precedence rule (`skills.md` §1.1: personal > project). Do not share a resolver.

## 3. Frontmatter — full field list

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | string | filename slug | **The selection key.** See §4 — this is a trap. |
| `description` | string | none | Shown in the `/config` picker |
| `keep-coding-instructions` | boolean | `false` | Keep the built-in SWE instructions |
| `force-for-plugin` | boolean | `false` | **Plugin styles only.** Auto-applies whenever the plugin is enabled, overriding the user's `outputStyle`. First-loaded wins if several set it. |

Binary confirmation of the parsed shape (plugin path shown; note the kebab→camel mapping):

```js
return { name: c, description: u, prompt: s.trim(), source: "plugin",
         forceForPlugin: Kwt(i["force-for-plugin"]),
         keepCodingInstructions: Kwt(i["keep-coding-instructions"]) }
```

The internal record is `{ name, description, prompt, source, baseDir, keepCodingInstructions }`,
where `prompt` is the trimmed Markdown body and `source` ∈ `built-in | user | project | plugin`.

Unknown frontmatter keys are tolerated (the loader warns and ignores). As everywhere in ccstack:
**preserve unknown keys byte-faithfully; never round-trip through a typed struct.**

Size limit: `_rd = 1048576` — style files over **1 MiB are skipped** (the loader also skips
non-regular files). Confidence: High (literal in the loader).

## 4. `outputStyle` matches `name`, NOT the filename — verified, and it fails silently

This is the single most important finding in this document.

The docs say "the file name becomes the style name unless you set `name` in the frontmatter",
which reads as *either works*. **It does not.** Once `name` is set, the filename slug stops
resolving, and a miss is silent — no error, no warning, Claude just runs as Default.

**Sandbox test.** Fixture `<sandbox>/output-styles/probe.md` (written and asserted by me):

```markdown
---
name: Sandbox Probe
description: probe style
---

You must begin EVERY reply with the literal token ZZPROBE.
```

| `outputStyle` value | Result | Verdict |
|---|---|---|
| `"Sandbox Probe"` (the `name`) | reply began `ZZPROBE` | **applied** |
| `"probe"` (the filename slug) | normal reply, no token | **silently ignored** |
| `"NoSuchStyle"` | normal reply, no token | **silently ignored** |
| `"explanatory"` (lowercase built-in) | terse reply, no Insights | **silently ignored — case-sensitive** |

Consequences for ccstack, all of them product-relevant:

- **ccstack must resolve the selection key from parsed frontmatter, never from the filename.**
  Deriving it from the filename produces a config that looks right and does nothing.
- **"`outputStyle` names a style that does not exist" is a first-class drift check** — exactly the
  orphan-key class already in `README.md` §1.5. It is undetectable from the CLI.
- Matching is **case-sensitive and exact**. Offer a picker, never a free-text box.

## 5. Built-in styles — and a doc contradiction

Four built-ins: **Default**, **Proactive**, **Explanatory**, **Learning**. The last three are
literals in the binary:

```js
{name:"Proactive",  source:"built-in", description:"Claude executes immediately, minimizes
  interruptions, and prefers action over planning", keepCodingInstructions:!0, prompt:`…`}
{name:"Explanatory",source:"built-in", description:"Claude explains its implementation choices
  and codebase patterns", keepCodingInstructions:!0, prompt:`…`}
{name:"Learning",   source:"built-in", description:"Claude pauses and asks you to write small
  pieces of code for hands-on practice", keepCodingInstructions:!0, prompt:`…`}
```

**All three carry `keepCodingInstructions: true`.** Default is not a file at all — it is the
`c === null` branch, which also emits the coding instructions. So *every* built-in keeps them, and
only **custom** styles can drop them. The docs' framing ("Default is the existing system prompt…
custom output styles leave out… unless `keep-coding-instructions`") is correct but easy to misread
as "non-Default built-ins drop them". They do not.

ccstack should render `keep-coding-instructions` as a prominent, explained toggle — it is the
difference between "Claude still knows how to write code here" and "Claude is a writing assistant".

## 6. Effect timing

| Change | When it applies | Confidence |
|---|---|---|
| `outputStyle` settings key | **`/clear` or new session** — system prompt is built once at session start | High (docs + `settings.md` §3.13) |
| Editing a style file's body | Same — `/clear` or new session | High |
| Adding/removing a style file | Picker list refreshes; the *active* style still needs `/clear` | Medium — picker refresh not directly tested |

`outputStyle` sits in the **read-once → `/clear`** class in `settings.md` §3.13. It is one of the
few keys that is *not* live-watched, so ccstack's honest-constraints copy must say `/clear`, not
"applies immediately". Contrast: `statusLine` and `theme` are live (see the sibling docs).

Note the caching cost: changing the output style invalidates the prompt cache for the session.

## 7. How it relates to CLAUDE.md, `--append-system-prompt`, and subagents

| Feature | Mechanism | Replaces built-ins? |
|---|---|---|
| Output style | Appended to the **system prompt**; can *remove* the SWE instructions | Yes, if `keep-coding-instructions` is falsy |
| `CLAUDE.md` | A **user message** after the system prompt | No |
| `--append-system-prompt` | Appends to the system prompt, one invocation | No |
| Agents | Separate system prompt entirely | N/A |

They compose rather than conflict: a custom style with `keep-coding-instructions: false` still gets
CLAUDE.md, because CLAUDE.md is not part of the system prompt. Worth surfacing in ccstack — users
assume a style "replaces everything".

**Scope:** output styles apply to the **main conversation only**. Subagents run their own system
prompt and are unaffected. The one exception is a **fork**, which inherits the parent's full system
prompt. (Verified against the docs; not independently tested.)

## 8. Doc-vs-reality

| # | Claim | Reality | Impact |
|---|---|---|---|
| 1 | "The file name becomes the style name unless you set `name`" | Once `name` is set the filename **stops working**; selection is exact-match on `name` only, and a miss is **silent** | **High.** Filename-derived keys yield inert config |
| 2 | Implies unknown style surfaces some feedback | No error anywhere — silent fallback to Default | **High.** Motivates a ccstack drift check |
| 3 | `/output-style` command | **Removed in v2.1.91** (deprecated 2.1.73). Use `/config` → Output style | Medium. Don't reference it in UI copy |
| 4 | Easy to read as "built-in non-Default styles drop coding instructions" | All three built-ins set `keepCodingInstructions: true` | Medium. Affects explanatory copy |
| 5 | Selection stored "to `.claude/settings.local.json`" | True of the **picker**; the key is valid at any scope | Low, but ccstack should write the scope the user picked |

Not verified: `force-for-plugin` precedence when multiple plugins set it ("first one loaded" is
documented but load order is not deterministic from the outside), and managed-policy scope
(no managed settings dir on this machine).

## 9. How ccstack must READ this

1. **Scan** `output-styles/*.md` in: managed dir, `~/.claude/`, every `.claude/` from cwd up to
   repo root, and every enabled plugin's resolved `outputStyles` path(s).
2. **Parse frontmatter only** for identity. The record is
   `{selectionName, description, keepCodingInstructions, forceForPlugin, source, path, rawBody, unknownKeys}`.
   `selectionName = frontmatter.name ?? basename(file, ".md")` — and store **which of the two it
   came from**, because that determines whether the filename is also a valid key (it is only when
   `name` is absent).
3. **Skip** files > 1 MiB and non-regular files, mirroring the loader.
4. **Resolve the active style**: read `outputStyle` from the merged settings chain, then exact,
   case-sensitive match against `selectionName` over built-ins + discovered files. Plugin styles
   with `force-for-plugin` override the setting.
5. **Drift checks** (all invisible from the CLI, all real):
   - `outputStyle` set to a name no style provides → **inert config**.
   - `outputStyle` set to a **filename slug** of a style that declares a different `name` → the
     single most likely user mistake.
   - Two styles at the same scope declaring the same `name`.
   - A plugin style with `force-for-plugin` silently overriding the user's `outputStyle` — the user
     will believe their setting is active.

## 10. How ccstack must WRITE this

- **Style files are ccstack-owned and safe to write.** Plain files in the truth repo; no live
  process races. Preserve unknown frontmatter keys and body bytes exactly.
- **Renaming is the dangerous edit.** Changing frontmatter `name` silently breaks every settings
  file that selects it. ccstack must offer to rewrite the `outputStyle` key in every scope that
  referenced the old name, or refuse the rename.
- **Never write plugin-provided styles in place** — they live under `~/.claude/plugins/` and are
  overwritten on plugin update. Adopt into the truth repo first (same rule as skills/agents).
- **Selecting a style** = writing the `outputStyle` string into a ccstack-owned settings file at
  the user's chosen scope. Use a picker populated from discovery; never free text.
- **Always show the `/clear` constraint** in the UI at the moment of selection. This key does not
  live-reload, and silently-not-applied is precisely the confusion ccstack exists to remove.

---

### Verification note

The `outputStyle` selection-key tests in §4 were run against a real 2.1.215 binary in a
`CLAUDE_CONFIG_DIR` sandbox. Following the method rule from `merge-semantics-tests.md`, **each
fixture was printed and asserted before the probe ran**, so a stale or mangled fixture could not
produce a false negative. Real-config hashes for `~/.claude/settings.json` were identical before
and after; `~/.claude/output-styles/` still does not exist.

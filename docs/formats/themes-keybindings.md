# Format reference — Themes (`themes/*.json`) and Keybindings (`keybindings.json`)

> Validated against **Claude Code 2.1.215**. The **complete default keymap and the complete
> 118-action inventory in §7 are verbatim literals extracted from the binary** — they are the
> authority, and they differ from the published docs in several load-bearing ways. Behaviour
> (validation warnings, live reload, custom-theme tolerance) was tested in a `CLAUDE_CONFIG_DIR`
> sandbox (technique: `merge-semantics-tests.md` §1) with the user's live config proven unchanged.
>
> **No local corpus.** Neither `~/.claude/themes/` nor `~/.claude/keybindings.json` exists on this
> machine. Every example below is either quoted from the official docs or one **I wrote and
> executed in the sandbox**, labelled as such.
>
> Primary sources: <https://code.claude.com/docs/en/keybindings> ·
> <https://code.claude.com/docs/en/terminal-config#create-a-custom-theme>

---

# Part A — Themes

## 1. Location and selection

Custom themes are JSON files in **`~/.claude/themes/`** (user scope only — no project-scope theme
directory exists). Requires **≥ 2.1.118**.

- The **filename without `.json` is the slug**.
- Selecting one stores **`custom:<slug>`** as the theme preference.
- **Plugins can contribute themes** — the plugin loader reads a `themes/` directory alongside
  `commands`, `agents`, `skills`, `output-styles`, `workflows`, and a `themes` manifest field
  (with an `experimental.themes` alias) resolves extra paths.

Note the split: `theme` is stored in **`~/.claude.json`**, not `settings.json`, on a fresh profile
— the sandbox wrote `theme` into its `.claude.json`. Since `settings.md` §3.13 lists `theme` as a
live-watched *settings* key, both paths exist. **ccstack must read `theme` from the settings chain
but must never write `~/.claude.json`** (`README.md` §1.3, hard rule). Confidence: High that
`~/.claude.json` carries it on a fresh profile (observed); Medium on which wins when both are set —
not tested.

Built-in presets (from the sandbox's first-run picker, verbatim):

```
1. Auto (match terminal)          5. Light mode (colorblind-friendly)
2. Dark mode                      6. Dark mode (ANSI colors only)
3. Light mode                     7. Light mode (ANSI colors only)
4. Dark mode (colorblind-friendly)
```

Their `base` identifiers: `dark`, `light`, `dark-daltonized`, `light-daltonized`, `dark-ansi`,
`light-ansi` (all confirmed as binary literals).

## 2. Custom theme schema

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | string | filename slug | Display label in `/theme` |
| `base` | string | `dark` | One of `dark`, `light`, `dark-daltonized`, `light-daltonized`, `dark-ansi`, `light-ansi` |
| `overrides` | object | `{}` | Token name → colour value; unlisted tokens fall through to `base` |

All three fields are optional. Colour values accept `#rrggbb`, `#rgb`, `rgb(r,g,b)`,
`ansi256(n)`, or `ansi:<name>` (16 standard ANSI names, e.g. `red`, `cyanBright`).

### 2.1 Invalid values are tolerated, not rejected — verified

**Sandbox fixture I wrote** (`<sandbox>/themes/probe.json`), deliberately containing one invalid
colour and one non-existent token:

```json
{ "name": "Probe Theme", "base": "dark",
  "overrides": { "claude": "#bd93f9", "error": "not-a-color", "bogusToken": "#ffffff" } }
```

Result: `/theme` listed **`8. Probe Theme (custom)`** and the theme loaded normally. Unknown tokens
and invalid colour values are silently ignored, exactly as documented — **a typo cannot break
rendering**, but it also produces no feedback.

For ccstack this cuts both ways: writing a theme is low-risk, but a user's typo'd token is
**invisible**. ccstack should validate token names against the reference list and warn, since
Claude Code never will.

## 3. Colour token reference

Grouped as in the official docs; this is the set settable in `overrides`.

**Text and accent:** `claude`, `text`, `inverseText`, `inactive`, `subtle`, `suggestion`,
`permission`, `remember`

**Status:** `success`, `error`, `warning`, `merged`

**Input box / mode indicators:** `promptBorder`, `planMode`, `autoAccept`, `bashBorder`, `ide`,
`fastMode`

**Diff rendering:** `diffAdded`, `diffRemoved`, `diffAddedDimmed`, `diffRemovedDimmed`,
`diffAddedWord`, `diffRemovedWord`

**Fullscreen mode only:** `userMessageBackground`, `userMessageBackgroundHover`,
`bashMessageBackgroundColor`, `memoryBackgroundColor`, `selectionBg`

**Usage meter / speaker labels:** `rate_limit_fill`, `rate_limit_empty`, `briefLabelYou`,
`briefLabelClaude`

**Shimmer pairs** (lighter colour in the spinner's animated gradient — override alongside the base
token or the animation looks mismatched): `claudeShimmer`, `warningShimmer`, `permissionShimmer`,
`promptBorderShimmer`, `inactiveShimmer`, `fastModeShimmer`

**Subagent colours:** `<color>_FOR_SUBAGENTS_ONLY` where `<color>` ∈ `red, blue, green, yellow,
purple, orange, pink, cyan`. An agent with `color: blue` renders using `blue_FOR_SUBAGENTS_ONLY`.

**Rainbow gradient** (the `ultrathink`/`ultraplan` keywords): `rainbow_<color>` and
`rainbow_<color>_shimmer` where `<color>` ∈ `red, orange, yellow, green, blue, indigo, violet`.

The docs note the `/theme` interactive editor exposes the same tokens plus "a few single-purpose
accents such as onboarding screen colors that are omitted here" — so **this list is not exhaustive**
and ccstack should warn-not-error on unrecognised tokens.

## 4. Theme effect timing

| Change | When it applies | Confidence |
|---|---|---|
| Editing / adding a theme file | **Live** — `~/.claude/themes/` is watched | High (docs) |
| Creating the **first** theme when `themes/` didn't exist at startup | **Requires one restart**; live thereafter | High (docs) |
| `theme` preference key | Live-watched | High (`settings.md` §3.13) |

That first-run caveat is a real ccstack trap: creating `~/.claude/themes/` for a user whose session
started without it means the theme will not appear until restart. **Say so in the UI.**

---

# Part B — Keybindings

## 5. File, schema, and live reload

**`~/.claude/keybindings.json`** — user scope only. `/keybindings` creates or opens it.
**Changes are detected and applied without restarting** — confirmed in the sandbox debug log:

```
[keybindings] Watching for changes to <sandbox>/keybindings.json
```

Top-level shape:

| Field | Description |
|---|---|
| `$schema` | Optional JSON Schema URL (`https://www.schemastore.org/claude-code-keybindings.json`) |
| `$docs` | Optional documentation URL |
| `bindings` | Array of binding blocks, each `{context, bindings}` |

Verbatim zod from the binary — note the **third union member, which the docs never mention**:

```js
S.object({
  context: S.enum(SQt).describe("UI context where these bindings apply. Global bindings work everywhere."),
  bindings: S.record(
    S.string().describe('Keystroke pattern (e.g., "ctrl+k", "shift+tab")'),
    S.union([
      S.enum(eKi),
      S.string().regex(/^command:[a-zA-Z0-9:\-_]+$/)
        .describe('Command binding (e.g., "command:help", "command:compact"). Executes the slash command as if typed.'),
      S.null().describe("Set to null to unbind a default shortcut")
    ])
  )
})
```

### 5.1 `command:<slash-command>` bindings are undocumented

**A keystroke may be bound to any slash command**, not just a built-in action:

```json
{ "bindings": [ { "context": "Chat", "bindings": { "ctrl+y": "command:compact" } } ] }
```

Pattern: `^command:[a-zA-Z0-9:\-_]+$` — the colon in the charset means **namespaced plugin/skill
commands work too** (e.g. `command:superpowers:brainstorming`). This is entirely absent from
<https://code.claude.com/docs/en/keybindings> and is a genuinely useful ccstack feature: bind a
key to any installed skill or command.

Confidence: **High** on the schema (verbatim regex + describe string). **Medium** on runtime
behaviour — I wrote a `command:compact` binding and Claude Code loaded it without a validation
warning, but I did not confirm the keypress actually ran `/compact`. ccstack should offer it,
labelled as verified-by-schema.

## 6. Contexts — the docs list 19, the binary has 20

The authoritative list, from the sandbox's own error message when I supplied a bogus context:

```
[keybindings] [error] Unknown context "NotAContext" — Valid contexts: Global, Chat, Autocomplete,
Confirmation, Help, Transcript, HistorySearch, Task, ThemePicker, Settings, Tabs, Attachments,
Footer, MessageSelector, DiffDialog, DiffPanel, ModelPicker, Select, Plugin, Scroll
```

**`DiffPanel` is missing from the published docs.** It is distinct from `DiffDialog` and pairs with
the undocumented `app:*DiffFileList*` / `app:toggleDiff*` actions in §7.

| Context | Applies when |
|---|---|
| `Global` | Everywhere |
| `Chat` | Main chat input |
| `Autocomplete` | Autocomplete menu open |
| `Settings` | Settings menu |
| `Confirmation` | Permission and confirmation dialogs |
| `Tabs` | Tab navigation |
| `Help` | Help menu visible |
| `Transcript` | Transcript viewer |
| `HistorySearch` | History search (Ctrl+R) |
| `Task` | Background task running |
| `ThemePicker` | Theme picker dialog |
| `Attachments` | Image attachment navigation |
| `Footer` | Footer indicator navigation |
| `MessageSelector` | Rewind / summarize message selection |
| `DiffDialog` | Diff viewer navigation |
| **`DiffPanel`** | **Diff panel (undocumented)** |
| `ModelPicker` | Model picker effort level |
| `Select` | Generic select/list components |
| `Plugin` | Plugin dialog |
| `Scroll` | Conversation scrolling / text selection (fullscreen) |

`Doctor` context and `doctor:fix` existed before v2.1.205 — **confirmed removed**: zero occurrences
of `doctor:fix` in the 2.1.215 binary.

## 7. Complete action inventory — 118 actions, verbatim

This is the binary's own `eKi` array, the enum the schema validates against. It is the authority.
**Ten actions marked ★ are absent from the published docs.**

| Namespace | Actions |
|---|---|
| `app:` (14) | `interrupt`, `exit`, `toggleTodos`, `toggleTranscript`, ★`toggleBrief`, ★`toggleReplTab`, ★`toggleDiffNoiseFilter`, ★`diffFileListUp`, ★`diffFileListDown`, ★`toggleDiffPreSession`, ★`cycleDiffBase`, ★`toggleTerminal`, `redraw`, ★`openArtifact` |
| `history:` (3) | `search`, `previous`, `next` |
| `chat:` (14) | `cancel`, `killAgents`, `cycleMode`, `modelPicker`, `fastMode`, `thinkingToggle`, ★`workflowKeywordToggle`, `submit`, `newline`, `undo`, `externalEditor`, `stash`, `imagePaste`, `clearInput`, `clearScreen` |
| `autocomplete:` (4) | `accept`, `dismiss`, `previous`, `next` |
| `confirm:` (9) | `yes`, `no`, `previous`, `next`, `nextField`, `previousField`, `cycleMode`, `toggle`, `toggleExplanation` |
| `tabs:` (2) | `next`, `previous` |
| `transcript:` (2) | `toggleShowAll`, `exit` |
| `historySearch:` (5) | `next`, `accept`, `cancel`, `execute`, `cycleScope` |
| `task:` (1) | `background` |
| `theme:` (2) | `toggleSyntaxHighlighting`, ★`editCustom` |
| `help:` (1) | `dismiss` |
| `attachments:` (4) | `next`, `previous`, `remove`, `exit` |
| `footer:` (7) | `up`, `down`, `next`, `previous`, `openSelected`, `clearSelection`, ★`close` |
| `messageSelector:` (5) | `up`, `down`, `top`, `bottom`, `select` |
| `diff:` (7) | `dismiss`, `previousSource`, `nextSource`, `back`, `viewDetails`, `previousFile`, `nextFile` |
| `modelPicker:` (3) | `decreaseEffort`, `increaseEffort`, `thisSessionOnly` |
| `select:` (8) | `next`, `previous`, `pageUp`, `pageDown`, `first`, `last`, `accept`, `cancel` |
| `plugin:` (3) | `toggle`, `install`, `favorite` |
| `permission:` (1) | `toggleDebug` |
| `settings:` (5) | `search`, `retry`, ★`periodDay`, ★`periodWeek`, ★`sortByTokens` |
| `voice:` (1) | `pushToTalk` |
| `scroll:` (10) | `pageUp`, `pageDown`, `lineUp`, `lineDown`, `top`, `bottom`, `halfPageUp`, `halfPageDown`, `fullPageUp`, `fullPageDown` |
| `selection:` (8) | `copy`, `clear`, `extendLeft`, `extendRight`, `extendUp`, `extendDown`, `extendLineStart`, `extendLineEnd` |

The ★ actions come with binary-sourced descriptions:

| Action | Description (binary literal) |
|---|---|
| `app:toggleReplTab` | "switch tab" |
| `app:toggleDiffNoiseFilter` | "show/hide tests in diff panel" |
| `app:diffFileListUp` / `Down` | "scroll diff panel file list" |
| `app:toggleDiffPreSession` | "show/hide pre-session changes in diff panel" |
| `app:cycleDiffBase` | "switch diff panel base" |

## 8. Default keymap — verbatim from the binary

The published docs are a curated subset; several defaults below are documented nowhere. Chords use
a space separator.

**Global** — ★ marks a default absent from the docs:

| Keystroke | Action |
|---|---|
| `ctrl+c` | `app:interrupt` |
| `ctrl+d` | `app:exit` |
| `ctrl+t` | `app:toggleTodos` |
| `ctrl+o` | `app:toggleTranscript` |
| ★`ctrl+shift+b` | `app:toggleBrief` |
| `ctrl+r` | `history:search` |
| ★`ctrl+up` / ★`meta+up` | `app:diffFileListUp` |
| ★`ctrl+down` / ★`meta+down` | `app:diffFileListDown` |
| ★`ctrl+]` | `app:openArtifact` |

**Chat:**

| Keystroke | Action |
|---|---|
| `escape` | `chat:cancel` |
| `ctrl+l` | `chat:clearInput` |
| `cmd+k` | `chat:clearScreen` |
| `ctrl+x ctrl+k` | `chat:killAgents` |
| `shift+tab` (`meta+m` on legacy Windows) | `chat:cycleMode` |
| `meta+p` | `chat:modelPicker` |
| `meta+o` | `chat:fastMode` |
| `meta+t` | `chat:thinkingToggle` |
| ★`meta+w` | `chat:workflowKeywordToggle` |
| `enter` | `chat:submit` |
| `ctrl+j` | `chat:newline` |
| `up` / `down` | `history:previous` / `history:next` |
| `ctrl+_`, ★`ctrl+-`, `ctrl+shift+-`, ★`ctrl+shift+_` | `chat:undo` |
| `ctrl+x ctrl+e`, `ctrl+g` | `chat:externalEditor` |
| `ctrl+s` | `chat:stash` |
| `ctrl+v` (`alt+v` Windows; **both** on WSL) | `chat:imagePaste` |
| `space` | `voice:pushToTalk` |

**Settings** — the docs list only `/` and `R`; the binary also has:

| Keystroke | Action |
|---|---|
| `up`/`down`/`k`/`j`/`ctrl+p`/`ctrl+n` | `select:previous` / `select:next` |
| `space`, `enter` | `select:accept` |
| `escape` | `confirm:no` |
| `/` | `settings:search` · `r` → `settings:retry` |
| ★`d` / ★`w` | `settings:periodDay` / `settings:periodWeek` |
| ★`t` | `settings:sortByTokens` |
| ★`ctrl+u` / ★`ctrl+d` | `scroll:halfPageUp` / `scroll:halfPageDown` |

**Transcript** — the docs list 2 actions; the binary binds **20 keystrokes**, a full pager:
`ctrl+e`→`toggleShowAll`; `ctrl+c`/`escape`/`q`→`exit`; ★`ctrl+u`/★`ctrl+d`→half-page;
★`ctrl+b`/★`ctrl+f`→full-page; ★`ctrl+n`/★`ctrl+p`→line; ★`g`/★`shift+g`→top/bottom;
★`j`/★`k`→line; ★`space`/★`b`→full-page; ★`up`/★`down`→line; ★`home`/★`end`→top/bottom.

**Footer** — docs omit ★`ctrl+p`→`footer:up`, ★`ctrl+n`→`footer:down`, ★`x`→`footer:close`.

**Task:** `ctrl+x ctrl+b` and `ctrl+b` → `task:background`.
**ThemePicker:** `ctrl+t`→`theme:toggleSyntaxHighlighting`, ★`ctrl+e`→`theme:editCustom`.
**Select:** adds ★`pageup`/★`pagedown`/★`home`/★`end` → `select:pageUp`/`pageDown`/`first`/`last`.
**Plugin:** `space`→`toggle`, `i`→`install`, `f`→`favorite`.
**DiffDialog / Scroll / Autocomplete / Confirmation / Tabs / HistorySearch / Attachments /
MessageSelector / ModelPicker / Help** match the published tables.

A sandbox session loading a 4-block file reported **`KeybindingSetup initialized with 185
bindings`** — that is the merged default+user total, a useful sanity number for ccstack.

## 9. Keystroke syntax

**Modifiers**, `+`-separated: `ctrl`/`control` · `shift` · `alt`/`opt`/`option`/`meta` ·
`cmd`/`command`/`super`/`win`. Confirmed by the binary's parser:

```js
case"ctrl":case"control": r.ctrl=!0; break;
case"alt":case"opt":case"option": r.alt=!0; break;
case"shift": r.shift=!0; break;
case"meta": r.meta=!0; break;
case"cmd":case"command":case"super":case"win": r.super=!0; break;
```

Note `meta` maps to **`alt`**, while `cmd` maps to **`super`** — they are different modifiers
despite the docs grouping `meta` with alt/option. The `cmd`/super group is only detected in
terminals reporting Super (Kitty protocol, xterm `modifyOtherKeys`); **most terminals do not send
it**, so ccstack should warn when a user binds `cmd+…`.

**Uppercase:** a standalone uppercase letter implies Shift (`K` ≡ `shift+k`) — useful for vim-style
bindings. But **with a modifier it does not**: `ctrl+K` ≡ `ctrl+k`.

**Chords:** space-separated sequences — `ctrl+k ctrl+s`.

**Special keys:** `escape`/`esc`, `enter`/`return`, `tab`, `space`, `up`/`down`/`left`/`right`,
`backspace`, `delete`, plus `pageup`/`pagedown`/`home`/`end` and the mouse pseudo-keys
`wheelup`/`wheeldown` (both used in the `Scroll` defaults).

**Unbind** with `null`.

## 10. Conflict handling and validation

Validation runs at load, writes to the debug log, and **surfaces nothing in normal use**. Verified
with a deliberately broken fixture:

```json
{ "bindings": [
  { "context": "Chat", "bindings": { "ctrl+e": "chat:externalEditor", "ctrl+u": null } },
  { "context": "Chat", "bindings": { "ctrl+y": "command:compact" } },
  { "context": "NotAContext", "bindings": { "ctrl+q": "app:redraw" } },
  { "context": "Chat", "bindings": { "ctrl+c": "chat:submit", "ctrl+b": "chat:stash",
                                     "zzz+q": "app:redraw", "ctrl+w": "bogus:action" } }
] }
```

Debug output:

```
[keybindings] Loaded 8 user bindings from <sandbox>/keybindings.json
[keybindings] Found 2 validation issue(s)
[keybindings] [error] Unknown context "NotAContext" — Valid contexts: …
[keybindings] [error] "ctrl+c" may not work: Cannot be rebound - used for interrupt/exit (hardcoded)
[keybindings] KeybindingSetup initialized with 185 bindings, 2 warnings
```

**What this reveals — and it matters for ccstack:**

- Only **2 of 4** planted problems were reported. `zzz+q` (unparseable keystroke) and
  `bogus:action` (not in the enum) produced **no warning at all** — they were silently dropped
  (note "Loaded 8 user bindings" counts entries, not survivors).
- **`ctrl+b` was accepted with no tmux-conflict warning**, despite the docs listing Ctrl+B as a
  documented multiplexer conflict.
- Warnings are **debug-log only**. A user with a broken keybindings file sees nothing.
- The valid rebind **did apply live** — the sandbox TUI footer showed `ctrl+e to edit in Vim`.

**Reserved (cannot be rebound):** `Ctrl+C` (interrupt), `Ctrl+D` (exit), `Ctrl+M` (identical to
Enter — both send CR), Caps Lock (never delivered).

**Terminal conflicts (documented, but not all warned about):** `Ctrl+B` tmux prefix, `Ctrl+A` GNU
screen prefix, `Ctrl+Z` SIGTSTP.

**Chord prefix reservation:** a chord in *any active context* keeps its prefix reserved. To reclaim
`ctrl+x` as a single key you must unbind all three defaults — `ctrl+x ctrl+k` and `ctrl+x ctrl+e`
in `Chat`, and `ctrl+x ctrl+b` in `Task`. Unbinding only some leaves the prefix in chord-wait mode.
This is a cross-context invariant ccstack must model explicitly.

**Vim mode** operates independently: vim handles text-level input, keybindings handle
component-level actions. Escape in vim switches INSERT→NORMAL rather than firing `chat:cancel`.
Vim motions are **not** remappable here — use `vimInsertModeRemaps` (see `terminal-config.md`).

## 11. Doc-vs-reality

| # | Claim | Reality | Impact |
|---|---|---|---|
| 1 | 19 contexts listed | **20** — `DiffPanel` undocumented | **High.** A validator built from docs rejects a valid context |
| 2 | Action tables are complete | **10 actions undocumented** (§7 ★) | **High.** Same failure mode |
| 3 | Values are actions or `null` | Third form: **`command:<slash-command>`**, entirely undocumented | **High.** A real feature ccstack can expose |
| 4 | Default tables are complete | Many undocumented defaults (§8 ★), esp. Transcript (20 keystrokes vs 2 documented) and Settings | Medium. Affects conflict detection |
| 5 | "Claude Code validates… duplicate bindings, multiplexer conflicts" | Unparseable keystrokes and unknown actions produced **no warning**; `ctrl+b` produced **no tmux warning** | **High.** ccstack cannot rely on CC to validate |
| 6 | `Doctor` context / `doctor:fix` | Confirmed **gone** in 2.1.215 (0 refs) | Low |
| 7 | `meta` grouped with alt/option | Parser maps `meta`→alt but `cmd`→**super**, a different modifier | Medium |

**Could not verify:** that a `command:` binding actually fires the slash command on keypress
(schema-verified only); whether duplicate bindings within one context warn (my duplicates were
across blocks); plugin-contributed theme loading end-to-end (no plugin on this machine ships
`themes/`); and project-scope keybindings (no evidence any exist — treat as user-scope only).

## 12. How ccstack must READ this

1. **Themes:** scan `~/.claude/themes/*.json`; slug = basename. Read the active preference from the
   settings chain (`theme`), and additionally from `~/.claude.json` read-only. A `custom:<slug>`
   value naming a missing file is a drift check — and, like everything here, silent.
2. **Keybindings:** parse `~/.claude/keybindings.json`, preserving `$schema`/`$docs` and unknown
   keys byte-faithfully.
3. **Validate against the §6/§7 inventories, not the docs.** ccstack should be the tool that
   catches what Claude Code silently drops: unparseable keystrokes, unknown actions, unknown
   contexts, reserved-key rebinds, multiplexer conflicts.
4. **Compute effective bindings** as defaults (§8) overlaid with user blocks in array order, with
   `null` removing. Later blocks override earlier ones for the same context+keystroke. Confidence:
   Medium — inferred from the merged-total figure, not exhaustively tested.
5. **Model chord-prefix reservation across contexts** — the `ctrl+x` case is the worked example.

## 13. How ccstack must WRITE this

- Both files are **user-scope, ccstack-owned, and safe to write** — plain files, live-reloaded, no
  process races. Neither exists yet on this machine, so ccstack will typically be creating them.
- **Warn about the first-theme restart caveat** (§4) when creating `~/.claude/themes/` for the
  first time in a running session.
- **Offer `command:` bindings** — bind any slash command or namespaced skill to a key. Validate
  against `^command:[a-zA-Z0-9:\-_]+$` and check the command exists.
- **Warn on `cmd+…` bindings** — most terminals never deliver Super.
- **Validate theme tokens against §3 and warn, never block** — the list is explicitly
  non-exhaustive, and Claude Code silently ignores unknown tokens either way.
- **Do not offer to rebind** `Ctrl+C`, `Ctrl+D`, `Ctrl+M`, or Caps Lock.
- When unbinding a chord, **prompt to unbind the whole prefix family across contexts**, or the
  reclaimed key will not work.

---

### Verification note

Context list, validation behaviour, live reload, and custom-theme tolerance were tested against a
real 2.1.215 binary in a `CLAUDE_CONFIG_DIR` sandbox driven through a pseudo-terminal. Each fixture
was printed and asserted before its probe, per the method rule in `merge-semantics-tests.md`. The
default keymap and 118-action inventory are verbatim binary literals, not observations.
`~/.claude/settings.json` was byte-identical before and after (sha256 `245c86278723f7d63272…`), and
`~/.claude/themes/` and `~/.claude/keybindings.json` still do not exist.

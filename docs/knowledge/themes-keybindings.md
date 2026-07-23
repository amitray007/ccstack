# Themes & keybindings

> Two user-scope personalisation files: color themes (`themes/*.json`) and key remaps (`keybindings.json`) · **Editable config** · **live**

## What it is

Two separate but adjacent surfaces, both **user scope only**, both ccstack-owned and safe to write,
both live-reloaded, and — crucially — both files where **Claude Code validates almost nothing and
warns only to the debug log**. That silence is the ccstack value-add: a typo'd theme token or an
unparseable keystroke is dropped with zero user-visible feedback.

- A **theme** is a JSON file of color-token overrides on a base preset. Selecting one stores
  `custom:<slug>` as the theme preference.
- **keybindings.json** remaps component-level actions per UI context, and — undocumented — can bind
  a key to **any slash command or namespaced skill**.

**No local corpus.** Neither `~/.claude/themes/` nor `~/.claude/keybindings.json` exists on this
machine. Every example is from the docs or written-and-executed in a `CLAUDE_CONFIG_DIR` sandbox;
the default keymap and the 118-action inventory are verbatim binary literals.

## Where it lives

| Surface | Path | Scope | Selection / activation |
|---|---|---|---|
| Custom themes | `~/.claude/themes/<slug>.json` | user only (≥ 2.1.118) | `theme` = `custom:<slug>` |
| Plugin themes | `<plugin>/themes/` (+ `themes` / `experimental.themes` manifest) | plugin | `theme` = `custom:<plugin>:<slug>` |
| Keybindings | `~/.claude/keybindings.json` | user only | live-reloaded, `/keybindings` opens it |

**No project-scope theme dir and no evidence of project-scope keybindings** — treat both as
user-scope only. Note the split: on a fresh profile `theme` is written into **`~/.claude.json`**,
not `settings.json`, even though `settings.md` lists `theme` as a live-watched *settings* key.
ccstack must read `theme` from the settings chain but **never write `~/.claude.json`** (D3, hard
rule).

## Configuration

### Theme file schema

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | string | filename slug | Display label in `/theme` |
| `base` | string | `dark` | `dark`, `light`, `dark-daltonized`, `light-daltonized`, `dark-ansi`, `light-ansi` |
| `overrides` | object | `{}` | Token name → color; unlisted tokens fall through to `base` |

All three optional. Colors accept `#rrggbb`, `#rgb`, `rgb(r,g,b)`, `ansi256(n)`, or `ansi:<name>`.
Token groups (settable in `overrides`): text/accent (`claude`, `text`, `subtle`, `suggestion`,
`permission`, …), status (`success`, `error`, `warning`, `merged`), input box / mode indicators
(`promptBorder`, `planMode`, `autoAccept`, `bashBorder`, `fastMode`), diff rendering (`diffAdded`,
`diffRemoved`, word/dimmed variants), fullscreen-only backgrounds, usage-meter/speaker labels,
**shimmer pairs** (`claudeShimmer`, … — override alongside the base token or the animation looks
mismatched), subagent colors (`<color>_FOR_SUBAGENTS_ONLY`), and the rainbow gradient
(`rainbow_<color>` / `_shimmer`). **The token list is explicitly non-exhaustive** — the `/theme`
editor exposes more.

### Keybindings schema

Top level: `$schema` (optional URL), `$docs` (optional URL), `bindings` (array of `{context,
bindings}` blocks). Each binding value is one of three forms — the **third is undocumented**:

```js
S.union([
  S.enum(eKi),                                   // one of 118 built-in actions
  S.string().regex(/^command:[a-zA-Z0-9:\-_]+$/), // command:<slash-command> — UNDOCUMENTED
  S.null()                                        // unbind a default
])
```

`command:` bindings run any slash command as if typed — and the colon in the charset means
**namespaced plugin/skill commands work too** (`command:superpowers:brainstorming`). This is a
genuinely useful ccstack feature absent from the published docs.

- **Contexts: the binary has 20, the docs list 19.** The authoritative list (from the binary's own
  error message): `Global, Chat, Autocomplete, Confirmation, Help, Transcript, HistorySearch, Task,
  ThemePicker, Settings, Tabs, Attachments, Footer, MessageSelector, DiffDialog, DiffPanel,
  ModelPicker, Select, Plugin, Scroll`. **`DiffPanel` is undocumented.** (`Doctor`/`doctor:fix`
  existed pre-2.1.205 — confirmed removed.)
- **Actions: 118, in the binary's `eKi` enum**, across namespaces `app:`, `chat:`, `history:`,
  `autocomplete:`, `confirm:`, `tabs:`, `transcript:`, `historySearch:`, `task:`, `theme:`, `help:`,
  `attachments:`, `footer:`, `messageSelector:`, `diff:`, `modelPicker:`, `select:`, `plugin:`,
  `permission:`, `settings:`, `voice:`, `scroll:`, `selection:`. **Ten are undocumented** (e.g.
  `app:toggleBrief`, `app:openArtifact`, `chat:workflowKeywordToggle`, the diff-panel actions).
- **Keystroke syntax:** modifiers `+`-separated — `ctrl`/`control`, `shift`, `alt`/`opt`/`option`,
  **`meta`→alt**, **`cmd`/`command`/`super`/`win`→super** (a *different* modifier; most terminals
  never deliver Super). Uppercase letter implies Shift standalone (`K`≡`shift+k`) but not with a
  modifier. Chords are space-separated (`ctrl+k ctrl+s`). Unbind with `null`.

## How the data is structured and exposed

### On-disk shape

Themes: a directory of `<slug>.json` files, each `{name?, base?, overrides?}`. Keybindings: a single
JSON file with a `bindings` array. The **effective** keymap is the binary's default keymap (185
merged bindings observed in a sandbox) overlaid with user blocks in array order, later blocks
winning per context+keystroke, `null` removing.

### ccstack's type model

Both have dedicated `SurfaceKind`s (`app/server/src/core/surface.ts`):

```ts
kind: "theme"        tier: "EditableConfig"   // SURFACE_TIER["theme"]
kind: "keybindings"  tier: "EditableConfig"   // SURFACE_TIER["keybindings"]
```

Both are `EditableConfig`, so both may be handed to `writeSurfaceFile`. The active `theme`
*preference* is a settings key, resolving through `effective-config.ts` as a **`scalar-override`**
key (highest tier wins, `winningSource` recorded) — but note the `~/.claude.json` complication
above: the preference may live outside the settings chain, and that store is read-only to ccstack.
Keybindings do **not** merge across scopes (user-only); the merge that matters is default-keymap ⊕
user-blocks, computed in-app, not the settings-tier merge engine.

### HTTP surface

`GET /api/theme-keys` and the theme content route expose both surfaces. Mutation preview/apply
routes manage global theme files, the active theme setting, and global/project keybindings while
preserving the reviewed diff contract.

## How ccstack handles it

- **Tier:** Editable config; user-scope, plain files, no process races.
- **Effect timing:** **live** for both — `~/.claude/themes/` is watched and `keybindings.json`
  live-reloads (`[keybindings] Watching for changes…`). **One trap:** creating the **first** theme
  when `themes/` didn't exist at session start requires **one restart**; live thereafter. Say so in
  the UI.
- **Toggle / select:** selecting a theme writes `custom:<slug>` into a ccstack-owned settings file;
  keybindings are edited as a file.
- **Reads:** scan `themes/*.json` (slug = basename); read `theme` from the settings chain **and**
  from `~/.claude.json` read-only; parse `keybindings.json` preserving `$schema`/`$docs`/unknown
  keys; compute effective bindings as default ⊕ user.
- **Writes:** validate against the §6/§7 **inventories, not the docs**; warn-not-block on
  unrecognised theme tokens (the list is non-exhaustive and CC silently ignores unknowns anyway);
  offer `command:` bindings; warn on `cmd+…` bindings; refuse to rebind reserved keys.

## Honest constraints

- **Claude Code validates almost nothing, and only to the debug log.** In a planted-error test only
  **2 of 4** problems were reported: an unparseable keystroke (`zzz+q`) and an unknown action
  (`bogus:action`) were **silently dropped**; `ctrl+b` was accepted with **no tmux-conflict
  warning**. A user with a broken file sees nothing. ccstack must be the validator CC isn't.
- **Invalid theme values are tolerated silently** — an invalid color or unknown token loads fine and
  produces no feedback. Low-risk to write, but a user's typo is invisible; validate token names
  against the reference list and warn, since CC never will. A `custom:<slug>` naming a missing file
  is a (silent) drift check.
- **Reserved keys cannot be rebound:** `Ctrl+C` (interrupt), `Ctrl+D` (exit), `Ctrl+M` (≡ Enter),
  Caps Lock. Do not offer to rebind them.
- **Chord-prefix reservation is cross-context.** A chord in *any* active context keeps its prefix
  reserved — to reclaim `ctrl+x` as a single key you must unbind all three defaults (`ctrl+x ctrl+k`
  and `ctrl+x ctrl+e` in `Chat`, `ctrl+x ctrl+b` in `Task`). ccstack must model this explicitly and
  prompt to unbind the whole prefix family.
- **Multiplexer conflicts** (`Ctrl+B` tmux, `Ctrl+A` screen, `Ctrl+Z` SIGTSTP) are documented but
  **not all warned about** — ccstack should warn where CC doesn't.
- **`command:` firing is schema-verified only** — a `command:compact` binding loaded without a
  warning, but the keypress-actually-runs-`/compact` behaviour was not confirmed. Offer it labelled
  "verified by schema".
- **Vim motions are not remappable here** — keybindings are component-level; text-level vim uses
  `vimInsertModeRemaps` (see `terminal-config.md`).

## Build status

**Built.** `core/theme-keys.ts`, the theme/keybinding routes, and the Theme & keys screen provide
theme inventory/content management, keybinding parsing and validation, syntax-highlighted editing,
and reviewed mutations. Empty installations receive explicit create affordances. Themes remain
Global-only because Claude Code has no project theme location.

## Source

`docs/formats/themes-keybindings.md` (Part A themes §1–§4, Part B keybindings §5–§10, §11
doc-vs-reality, §12–§13 read/write). Cross-refs: `settings.md` §3.8 (`theme` row) & §3.13 (live),
`README.md` §1.3 (never write `~/.claude.json`, D3), `surface-inventory.md` §2.2b (tier),
`terminal-config.md` (`vimInsertModeRemaps`).

# Format reference — Terminal configuration

> Validated against **Claude Code 2.1.215**. Settings schemas are **verbatim zod definitions**
> extracted from the binary with `strings -a`. Unlike the sibling documents, most of this surface
> is **not a file format** — it is a set of settings keys plus `/terminal-setup`, a command that
> writes to *other applications'* config files. That distinction drives the ccstack guidance in
> §9.
>
> This document deliberately overlaps `settings.md` §3 only where it adds something: exact enum
> values, merge semantics, or a correction. **§2.3 documents `vimInsertModeRemaps`, a real settings
> key missing from `settings.md` §3 entirely.**
>
> Primary sources: <https://code.claude.com/docs/en/terminal-config> ·
> <https://code.claude.com/docs/en/keybindings>

---

## 1. Scope: what "terminal config" actually covers

Four distinct mechanisms, which ccstack must not conflate:

| Mechanism | Written where | ccstack may write? |
|---|---|---|
| Claude Code settings keys (§2) | ccstack-owned `settings.json` | **Yes** |
| `/terminal-setup` (§3) | **Other apps' config** — VS Code `settings.json`, iTerm2/Apple Terminal prefs, Alacritty/Zed configs | **No — out of scope** |
| `~/.tmux.conf` (§5) | User's tmux config | **No — but ccstack should detect and advise** |
| Environment variables (§6) | Shell profile or settings `env` | **Yes**, via `env` |

The second and third are the reason this page exists in the official docs at all, and they are
precisely the parts ccstack **cannot** manage. Be honest about that in the UI rather than
presenting a "Terminal" tab that silently only half-works.

## 2. Settings keys

### 2.1 Notifications

```js
preferredNotifChannel: S.enum(ute).optional().catch(void 0)
  .describe("Preferred OS notification channel")
// ute = ["auto","iterm2","terminal_bell","iterm2_with_bell","kitty","ghostty","notifications_disabled"]
```

| Value | Meaning |
|---|---|
| `auto` | Default. Desktop notification in Ghostty, Kitty, iTerm2; nothing elsewhere |
| `terminal_bell` | Ring the terminal bell |
| `iterm2` | iTerm2 escape-sequence notification |
| `iterm2_with_bell` | Both |
| `kitty` | Kitty notification protocol |
| `ghostty` | Ghostty notification |
| `notifications_disabled` | Off entirely |

**The docs mention only `terminal_bell`.** The full 7-value enum is a binary literal, and
`notifications_disabled` and `iterm2_with_bell` in particular are useful and undiscoverable —
a good ccstack picker. `.catch(void 0)` means an invalid value is **silently dropped** to the
default, so ccstack should validate rather than let it vanish.

Related keys already in `settings.md` §3: `agentPushNotifEnabled`, `inputNeededNotifEnabled` (both
present in the user's live settings).

Notifications over SSH reach the local machine. Ghostty/Kitty forward without setup; **iTerm2
requires** Settings → Profiles → Terminal → "Notification Center Alerts" → Filter Alerts → "Send
escape sequence-generated alerts". Inside tmux, passthrough is required (§5).

For a custom sound or command, use a **`Notification` hook** — it runs *alongside* the built-in
notification rather than replacing it (see `hooks.md`):

```json
{ "hooks": { "Notification": [ { "hooks": [
  { "type": "command", "command": "afplay /System/Library/Sounds/Glass.aiff" } ] } ] } }
```

This is the recommended path for terminals that get no desktop notification (Warp, VS Code
integrated terminal).

### 2.2 Editor mode

`editorMode`: `"normal"` | `"vim"`. Enables vim-style prompt editing. Also settable via `/config` →
Editor mode. Enter still submits in INSERT mode (unlike real vim); use `o`/`O` in NORMAL, or
Ctrl+J, for a newline.

### 2.3 `vimInsertModeRemaps` — missing from `settings.md` §3

```js
vimInsertModeRemaps: S.record(S.string(), S.unknown()).optional().catch(void 0)
  .describe('Vim INSERT-mode key-sequence remaps, e.g. {"jj": "<Esc>"}. Each key is exactly two
   printable characters typed in sequence; "<Esc>" (return to NORMAL mode) is the only supported
   target. Applies when editorMode is "vim".')
```

```json
{ "editorMode": "vim", "vimInsertModeRemaps": { "jj": "<Esc>", "jk": "<Esc>" } }
```

Constraints, straight from the binary's own describe string — all three are enforced-by-convention
and worth validating in ccstack, since a violation is silently ignored:

- Each key is **exactly two printable characters**.
- **`"<Esc>"` is the only supported target.** The `S.unknown()` value type is permissive, but
  anything else does nothing.
- Only applies when `editorMode` is `"vim"`.

This is the **only** way to remap vim input — vim motions are not bindable through
`keybindings.json` (see `themes-keybindings.md` §10).

**Merge semantics:** it is an open map (`S.record`), so per `merge-semantics-tests.md` §2 it
**deep-merges per key**, higher scope winning per key. High confidence by rule; not separately
tested for this key.

**Action for ccstack:** add `vimInsertModeRemaps` to the `settings.md` §3 key reference — it is
absent there, making that reference incomplete.

### 2.4 Spinner customisation

```js
spinnerVerbs: S.object({
  mode: S.enum(["append","replace"]),
  verbs: S.array(S.string())
}).optional().describe('Customize spinner verbs. mode: "append" adds verbs to defaults,
                        "replace" uses only your verbs.')

spinnerTipsOverride: S.object({
  excludeDefault: S.boolean().optional(),
  tips: S.array(S.string())
}).optional().describe("Override spinner tips. …")

spinnerTipsEnabled: S.boolean().optional().describe("Whether to show tips in the spinner")
```

`settings.md` §2.4 documents the replace-vs-merge semantics; this section pins the **runtime**
behaviour, which is where a surprise lives.

**`spinnerVerbs` — resolver is unambiguous:**

```js
function $1t(){ let t = Vn().spinnerVerbs;
  if(!t) return t3s;                                        // defaults
  if(t.mode === "replace") return t.verbs.length > 0 ? t.verbs : t3s;
  return [...t3s, ...t.verbs] }                             // append
```

So: `replace` with an **empty** `verbs` array falls back to the defaults rather than producing an
empty list. `append` concatenates. `t3s` is the built-in verb list (`"Accomplishing"`,
`"Actioning"`, `"Actualizing"`, `"Architecting"`, `"Baking"`, `"Beaming"`, `"Beboppin'"`, … —
several hundred).

**`spinnerTipsOverride` — `excludeDefault` does NOT mean what it reads like:**

```js
function vfr(e){ if(!e?.excludeDefault) return !1; return e.tips.length > 0 }
// …
if (vfr(t.spinnerTipsOverride)) return r;   // custom tips ONLY
let n = [...VBf, ...buS, ...await l8a()];   // otherwise: all default tips, customs ignored
```

Reading the two together:

| `excludeDefault` | `tips` | Result |
|---|---|---|
| `true` | non-empty | **Only your tips** |
| `true` | empty | Defaults only — your (empty) override is inert |
| `false`/absent | non-empty | **Defaults only — your tips are silently discarded** |

The third row is the trap: **supplying `tips` without `excludeDefault: true` has no effect
whatsoever.** There is no merge mode — it is all-or-nothing, unlike `spinnerVerbs` which genuinely
appends. ccstack should either force `excludeDefault: true` whenever `tips` is non-empty, or warn
loudly that the tips will be ignored. Confidence: **High** (both functions read directly); not
separately runtime-tested.

### 2.5 Rendering and display

| Key | Type | Notes |
|---|---|---|
| `theme` | string | Preset name or `custom:<slug>` — see `themes-keybindings.md` Part A |
| `viewMode` | `default`\|`verbose`\|`focus` | Startup transcript view mode; `.catch(void 0)` |
| `verbose` | boolean | Present in the user's live settings |
| `language` | string | Preferred response/dictation language |
| `footerLinksRegexes` | array | Clickable footer badges from regex matches; **max 5 badges**, oldest displaced, cleared by `/clear`. User + local scope only |
| `prUrlTemplate` | string | PR link template; placeholders `{host} {owner} {repo} {number} {url}` |

`footerLinksRegexes` and `prUrlTemplate` are the no-script alternative to a status line for
surfacing IDs — worth cross-linking from ccstack's status line editor.

## 3. `/terminal-setup`

A one-shot command that writes into **other applications' configuration**. Run it in the host
terminal, **not** inside tmux or screen.

| Terminal | Shift+Enter for newline |
|---|---|
| Ghostty, Kitty, iTerm2, WezTerm, Warp, Apple Terminal, Windows Terminal | Works with no setup |
| VS Code, Cursor, Devin Desktop, Alacritty, Zed | **Run `/terminal-setup` once** |
| gnome-terminal, JetBrains IDEs (PyCharm, Android Studio) | Not available — use Ctrl+J or `\`+Enter |

Side effects beyond the keybinding, which users generally do not know about:

- **VS Code / Cursor / Devin Desktop:** sets `terminal.integrated.gpuAcceleration` to `"off"`
  (prevents garbled text) and adjusts `terminal.integrated.mouseWheelScrollSensitivity`. To undo
  the GPU change, set it back to `"auto"` and reload the window.
- **iTerm2:** enables "Applications in terminal may access clipboard" so `/copy` works. Detected
  even from inside tmux. **Requires an iTerm2 restart.**
- **Apple Terminal:** enables Option-as-Meta and **turns off the audible bell**. Since **v2.1.211**
  it leaves the bell alone in screen-reader mode; earlier versions disabled it regardless. If an
  old run silenced it, re-enable under Settings → Profiles → Advanced → "Audible bell".

Existing bindings are preserved; a second run reports `… already configured` and changes nothing.

**Ctrl+J and `\`+Enter always work**, in every terminal, with no setup — the honest answer for
anyone whose terminal is in row 3.

To rebind newline, or swap Enter/Shift+Enter, map `chat:newline` and `chat:submit` in
`keybindings.json` (see `themes-keybindings.md`).

## 4. Option-as-Meta on macOS

Option-key shortcuts (`meta+p` model picker, `meta+o` fast mode, `meta+t` thinking, `meta+w`
workflow keywords — see the verified default keymap in `themes-keybindings.md` §8) **do nothing**
until the terminal sends Option as a modifier.

| Terminal | How |
|---|---|
| Apple Terminal | Settings → Profiles → Keyboard → "Use Option as Meta Key" (also done by `/terminal-setup`) |
| iTerm2 | Settings → Profiles → Keys → General → Left/Right Option = "Esc+" |
| VS Code | `"terminal.integrated.macOptionIsMeta": true` |
| Ghostty, Kitty, others | An Option-as-Alt / Option-as-Meta setting in the config file |

ccstack cannot set any of these. It **can** detect the terminal (`$TERM_PROGRAM`) and show the
right instructions — a genuinely useful, honest feature.

## 5. tmux

Inside tmux two things break by default: Shift+Enter submits instead of inserting a newline, and
desktop notifications plus the progress bar never reach the outer terminal.

```bash
# ~/.tmux.conf
set -g allow-passthrough on
set -s extended-keys on
set -as terminal-features 'xterm*:extkeys'
```

Then `tmux source-file ~/.tmux.conf`. `allow-passthrough` lets notifications and progress updates
through; the `extended-keys` lines let tmux distinguish Shift+Enter from Enter.

Shift+Enter needs this **even when the outer terminal supports it natively**.

## 6. Rendering mode and environment variables

**Fullscreen rendering** — for flicker or jumping scrollback. Draws to the terminal's alternate
screen: flat memory, mouse scroll and selection support. Enable with `/tui fullscreen` (persists,
relaunches the conversation intact) or `CLAUDE_CODE_NO_FLICKER=1`.

| Variable | Effect |
|---|---|
| `CLAUDE_CODE_NO_FLICKER=1` | Start in fullscreen rendering |
| `CLAUDE_CODE_FORCE_SYNC_OUTPUT=1` | Force synchronized output for terminals that support it but aren't auto-detected (e.g. Emacs `eat`) — fixes flicker **without** changing renderer |

Settable via the settings `env` map, which ccstack **can** write:

```json
{ "env": { "CLAUDE_CODE_NO_FLICKER": "1" } }
```

Fullscreen changes keybinding behaviour: the `Scroll` context activates, `chat:clearInput`/
`chat:clearScreen` gain double-press-to-`/clear`, `historySearch:cycleScope` becomes meaningful,
and `transcript:toggleShowAll` stops applying. ccstack's keybinding editor should note that several
defaults are fullscreen-only.

**Paste behaviour** (not configurable, worth surfacing): pastes over **800 characters or more than
two lines** collapse to a placeholder like `[Pasted text #1 +120 lines]`; full content is still
sent. The VS Code integrated terminal can drop characters from very large pastes — prefer
file-based workflows there.

## 7. Effect timing

| Change | When it applies | Confidence |
|---|---|---|
| `preferredNotifChannel`, `theme`, `verbose`, `viewMode`, spinner keys | **Live** — settings watched | High (`settings.md` §3.13 "live (watched)") |
| `editorMode`, `vimInsertModeRemaps` | Live (UI keys) | Medium — inferred from class, not tested |
| `env` map additions | **New session** — env is read at startup | High |
| `/terminal-setup` writes | Depends on the *other* app: VS Code reloads, **iTerm2 needs a restart** | High (docs) |
| `~/.tmux.conf` | `tmux source-file ~/.tmux.conf` | High (docs) |

## 8. Doc-vs-reality

| # | Claim | Reality | Impact |
|---|---|---|---|
| 1 | `preferredNotifChannel` shown only as `terminal_bell` | **7-value enum** incl. `notifications_disabled`, `iterm2_with_bell`, `kitty`, `ghostty`, `auto` | Medium. ccstack should offer all 7 |
| 2 | `spinnerTipsOverride.excludeDefault` reads as optional refinement | **Without `excludeDefault: true`, `tips` are silently discarded entirely** | **High.** Config that looks right does nothing |
| 3 | — | `vimInsertModeRemaps` is **absent from `settings.md` §3** | Medium. That reference needs updating |
| 4 | `spinnerVerbs` mode `replace` | `replace` with an **empty** array silently falls back to defaults | Low |
| 5 | `/terminal-setup` described as a keybinding fix | Also changes GPU acceleration, scroll sensitivity, clipboard access, and the **audible bell** | Medium. Users should be told before running it |

**Could not verify** (all require a real terminal integration or GUI, out of sandbox reach):
`/terminal-setup`'s writes to VS Code/iTerm2/Alacritty/Zed configs; the notification channels'
actual behaviour per terminal; tmux passthrough; fullscreen rendering; and the runtime spinner
behaviour of §2.4 (the resolver functions were read, not executed). No `strings` evidence of the
documented `Installed VSCode terminal Shift+Enter key binding` message was found in the binary,
so those exact strings are **unconfirmed** — likely constructed at runtime.

## 9. How ccstack must READ and WRITE this

**Read:**

1. Pull the §2 keys from the merged settings chain with provenance, as usual.
2. `vimInsertModeRemaps` is an **open map** → deep-merge per key across scopes.
   `spinnerVerbs`/`spinnerTipsOverride` are closed objects → higher scope replaces wholesale.
3. Detect the host terminal (`$TERM_PROGRAM`, `$TERM`) and whether running inside tmux (`$TMUX`),
   so advice can be specific instead of generic.

**Write — and this is the important part:**

- **ccstack writes settings keys only.** It must **never** write VS Code `settings.json`, iTerm2
  preferences, Apple Terminal profiles, Alacritty/Zed configs, or `~/.tmux.conf`. Those belong to
  other applications, are outside the truth-repo model, and have no safe merge story.
- For everything in that category, ccstack should **detect and instruct**: "Shift+Enter needs
  `/terminal-setup` in VS Code — run it in Claude Code" or "you're in tmux; add these three lines
  to `~/.tmux.conf`", with a copy button. Detect-and-instruct, never mutate.
- **Warn before recommending `/terminal-setup`** — it changes GPU acceleration, scroll sensitivity,
  clipboard permissions, and the audible bell, none of which the name implies.
- **Validate the silent-failure keys.** ccstack's real value here is catching what Claude Code
  discards without comment: an invalid `preferredNotifChannel` (`.catch(void 0)`),
  `spinnerTipsOverride.tips` without `excludeDefault: true`, `vimInsertModeRemaps` keys that aren't
  exactly two characters or don't target `"<Esc>"`, and `vimInsertModeRemaps` set while
  `editorMode` isn't `"vim"`.
- Notification **sounds** belong in a `Notification` hook, not here — link to the hooks editor
  rather than duplicating it.

---

### Verification note

All settings schemas and the spinner resolver functions in §2 are **verbatim literals** from the
2.1.215 binary. Unlike the sibling documents, the behavioural claims in §3–§6 are **documentation-
sourced and not sandbox-tested** — they depend on GUI terminal applications, tmux, and interactive
rendering that a headless `CLAUDE_CONFIG_DIR` sandbox cannot exercise. They are marked accordingly
in §8 rather than presented as verified. Nothing in the user's live configuration was read
non-read-only or modified; `~/.claude/settings.json` was byte-identical throughout
(sha256 `245c86278723f7d63272…`).

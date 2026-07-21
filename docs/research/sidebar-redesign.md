# Right sidebar — complete rethink

> Owner: *"I dislike the current idea of clicking on a button to edit things. I want to directly
> view the whole thing properly."* and *"rethink the complete right sidebar"*.
> This is a redesign brief, not a patch list. Written 2026-07-21 before any code.

## The measured problem

Panel at 898px tall, one real skill selected, measured in the running app:

| Section | Height | Share |
|---|---|---|
| Header (name + chip + close) | 50px | 6% |
| Enabled per scope | 120px | 13% |
| Frontmatter form | 242px | 27% |
| File (path + 3 buttons) | 125px | 14% |
| **Content — the actual file** | **244px** | **27%** |
| Footer | 40px | 4% |

**73% of the panel is chrome about the skill; 27% shows the skill.** And that 27% is a
read-only peek behind an `⏎ full editor` affordance that does nothing yet.

That is the whole complaint, and it is structural. Adding an "Edit" button to a panel that
already spends three-quarters of itself on metadata does not fix it — it adds a fifth thing
competing for space.

## The three failures

1. **Mode-switching.** View and edit as separate states means the common case (look at the file)
   and the next-most-common (change a line) are separated by a click and a re-render. The owner
   rejected this outright.
2. **Stacked-sections layout.** Every section is always expanded, so they compete linearly for
   height. Nothing can be primary because everything is present at once.
3. **Metadata outranks content.** The file — the actual object — is last in reading order and
   smallest in allocation.

## The redesign

### Principle: the file IS the panel

Invert the hierarchy. The panel shows the file, always editable, filling the available height.
Metadata attaches to it rather than stacking above it.

```
┌─────────────────────────────────────────┐
│ autoplan            [personal]  ⋯   ✕   │  ← header: identity + actions, ~44px
├─────────────────────────────────────────┤
│ ⌄ frontmatter                           │  ← collapsed by default, one line
├─────────────────────────────────────────┤
│                                         │
│   ---                                   │
│   name: autoplan                        │
│   description: |                        │
│     Auto-review pipeline …              │  ← THE FILE. Always editable.
│   ---                                   │     Takes all remaining height.
│                                         │
│   # Autoplan                            │
│   …                                     │
│                                         │
├─────────────────────────────────────────┤
│ Global ●  ~/.claude/…/SKILL.md   live   │  ← one status line, ~28px
└─────────────────────────────────────────┘
```

### What changes, and why

| Now | Becomes | Reason |
|---|---|---|
| Content peek, 27%, read-only | **Editable file, ~75% of height** | The owner wants to see the whole thing properly |
| `⏎ full editor` mode switch | **No modes.** Always editable | Directly rejected by the owner |
| "Enabled per scope" section, 120px | **Status line + popover** on the scope dot | It is reference data, consulted rarely, not worth 13% permanently |
| "Frontmatter" form, 242px | **Collapsed disclosure**, expandable | The frontmatter is *in the file* — the form is a convenience, not a second source of truth |
| "File" section, 125px (path + 3 buttons) | **`⋯` menu** + path in the status line | Three buttons permanently visible for rare actions is the definition of chrome |
| Sticky footer, 40px | **Merged into the status line** | Two footer-ish rows is one too many |

Net: ~537px of chrome becomes ~72px, and content goes from 244px to roughly 780px — **3.2×**.

### Save model — no Save button either

A Save button is a mode switch wearing different clothes. Instead:
- Edits are debounced, then run through W1's **dry-run**, and the resulting diff is what the
  status line reports ("2 lines changed · ⌘S to apply" / "saved").
- `⌘S` applies. `Esc` reverts to disk content.
- Nothing writes without the diff existing first — R5 holds, and the user still sees exactly what
  will change before it changes.

This keeps the spec's "dry-run first" guarantee while removing the click-to-edit gesture the
owner objected to.

### Where popovers finally earn their place

Request #3 and #8 asked for popovers and we shipped zero. This design gives them real work:
- **Scope dot → popover**: the per-tier precedence chain, which is genuinely tertiary detail
- **Path → popover**: file metadata (size, mtime, symlink target, plugin owner)

Both are consulted occasionally and currently consume 245px of permanent space between them.

### What stays honest

- **Plugin skills are not editable in place.** They are marketplace-owned cache files. The panel
  shows them read-only with the reason stated and "Adopt into truth repo" as the real path —
  refused server-side, not merely hidden.
- The status line keeps the effect chip: settings changes are **live**, per D4.

## Open question for the owner

**Editor library.** CodeMirror is rejected; Pierre (trees.software) was named as a candidate and
is being researched. The layout above is library-agnostic — it needs a component that is
always-editable, themeable to a monochrome dark system, and **round-trips markdown byte-faithfully**
(a WYSIWYG that normalises markdown would silently rewrite users' skill files, which is
disqualifying).

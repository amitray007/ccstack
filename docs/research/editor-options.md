# Editor library options for ccstack

Research date: 2026-07-21. All bundle numbers are either measured locally or cited.

## 1. Verdict on Pierre — not usable, it is not an editor

**Pierre does not ship a text editor library.** The thing at `trees.software` that the owner
saw is `@pierre/trees`: a **file tree / list-of-files renderer**, not a code editor.

Evidence:

- `trees.software/docs` describes a "path-first model" for building interactive tree UIs —
  "selection, focus, search, rename, drag and drop, Git status, and row annotations all use
  canonical paths." Its API surface is a React wrapper (`@pierre/trees/react`) and a vanilla
  class. There is no document model, no text buffer, no editing surface.
- The `pierrecomputer/pierre` monorepo contains exactly these packages: `diffs`, `path-store`,
  `pipes`, `theme`, `theming`, `tree-test-data`, `trees`. No editor package.
- npm registry: `@pierre/trees` (1.0.0-beta.5, Apache-2.0) and `@pierre/diffs` (1.2.12,
  Apache-2.0) exist. **`@pierre/editor` and `pierre-editor` both return 404 Not Found.**

Pierre the *company* does describe "a multiplayer rich-text editor" as part of its product —
but that is inside their hosted product (pierre.co), **not** an extractable open-source
library. Nothing to install.

Two honest asides, since the owner liked what they saw:

- `@pierre/trees` **is** genuinely relevant to ccstack — just for the *skill list / file
  browser* panel, not the editor. Apache-2.0, virtualized, keyboard + ARIA, Shiki-based
  theming with CSS custom property overrides. Worth a separate look for the left panel.
- Pierre's aesthetic is available directly: they publish a **theme** package (VS Code / Zed /
  Shiki color scheme). Since CodeMirror can consume the same token colors, **you can have the
  Pierre look without the Pierre editor.** That likely captures most of what the owner
  actually wanted.

It is still beta (`1.0.0-beta.5`) — pre-1.0 API churn risk if you adopt it for the tree.

## 2. The disqualifying axis: markdown round-trip fidelity

ccstack has a hard requirement — unknown YAML frontmatter keys and exact formatting must
survive a save untouched. This single axis eliminates an entire category before bundle size
or theming even matters.

> **LOUD FLAG — do not ship any of these: Tiptap, ProseMirror, Milkdown, Lexical, BlockNote.**
> They are WYSIWYG editors built on a *structured document model*. They do not store your
> markdown; they parse it into a node tree and **re-serialize it from scratch on save**.
> Anything the schema does not model is silently destroyed.

The mechanism, from primary sources:

- ProseMirror's own serializer "normalizes output to standard Markdown syntax, which can
  result in loss of the original formatting conventions." Documented concrete losses: soft
  breaks (single newlines) are converted to *spaces*; marks around whitespace-only regions
  emit stray empty tags; hard line breaks misbehave.
- Milkdown's stated design principle is "for every state in milkdown, there is an equal
  markdown" — i.e. the markdown is *derived from* the tree, which is exactly the lossy
  direction. Its dependency list confirms it: `remark-parse` + **`remark-stringify`**.
  `remark-stringify` regenerates markdown from an AST using *its own* configured style — it
  will happily rewrite `*` list markers to `-`, setext headings to ATX, and collapse
  whitespace.
- Tiptap markets "without losing fidelity," but **its own docs do not substantiate that.**
  The documented limitations page admits comments "may be lost if replaced by Markdown
  content" and table cells are restricted to single child nodes. There is **no** mention of
  YAML frontmatter anywhere — meaning frontmatter is not modelled, and unmodelled content is
  the content that gets dropped.

For a tool whose entire job is editing *other people's* SKILL.md files, an editor that
quietly rewrites a file the user did not intend to change is a data-loss bug, not a polish
issue. This is disqualifying regardless of how good the editing UX is.

CodeMirror, Monaco, and a textarea are all in the safe category for the same structural
reason: **they edit a plain string.** There is no serialization step, so there is nothing to
normalize. Fidelity is guaranteed by architecture, not by promises.

**The concrete case:** one of the owner's own skills carries an undocumented
`preamble-tier: 3` frontmatter key. ccstack's schema does not know that key exists. In a
WYSIWYG editor, "the schema does not know about it" and "it does not survive the save" are
the same statement — the user opens a skill, types one character in the body, and
`preamble-tier: 3` is gone from the file with no error and no diff they were shown. That is
the failure mode to design against.

I verified this rather than assuming it. I built a real CodeMirror 6 state with
`yamlFrontmatter({content: markdown()})` and fed it a deliberately hostile SKILL.md —
unknown YAML keys with inline flow maps, a YAML block scalar, `*` and `+` list markers, a
setext heading, tab-indented code, trailing double-space breaks, and an HTML comment:

```
byte-identical round trip: true
length in/out: 322 322
```

And directly against the owner's real case:

```
byte-identical: true
preamble-tier survived: true
```

CodeMirror passes for a structural reason worth stating plainly: it never *parses*
frontmatter into anything. `yamlFrontmatter` only tells the syntax highlighter which region
to color. The buffer stays a string end to end, so an unknown key is not "handled correctly"
— it is never touched at all. That is the property you want.

## 3. Comparison

Bundle sizes marked **measured** are from a real `esbuild --bundle --minify` + gzip of an
actual working editor config, done locally. Bundlephobia figures are marked *(bp)* and
over-count, since they bill shared transitive deps to every package separately.

| Library | Bundle (gzip) | React integration | MD round-trip | Theming | Health | License |
|---|---|---|---|---|---|---|
| **CodeMirror 6** | **172 KB measured** (md + YAML frontmatter + history + keymap) | No official wrapper; ~60-line `useEffect` hook, or `@uiw/react-codemirror` (v4.25.11, 2026-07-08) | **Byte-faithful — verified** | Fully themeable via `EditorView.theme` + `HighlightStyle`; no default chrome to fight | 12 open issues, pushed 2026-04-15; packages released within last 2 weeks | MIT |
| Monaco | **~2–5 MB** (cited; 5–10 MB uncompressed) | `@monaco-editor/react` 4.7.0 — **last release 2025-02-13** | Byte-faithful (plain string) | Themeable, but ships heavy VS Code chrome | 831 open issues, active (2026-07-20) | MIT |
| textarea + Prism/Shiki overlay | ~3 KB (rsce) + 7 KB Prism, or +63 KB Shiki *(bp)* | Trivial | Byte-faithful | Total control | **react-simple-code-editor last commit 2024-07-04 — effectively unmaintained** | MIT |
| Lexical | 53 KB core *(bp)*, more with plugins | First-class (`@lexical/react`) | **LOSSY — disqualified** | Themeable | 23.7k stars, very active | MIT |
| Tiptap | 7 KB react + 106 KB starter-kit *(bp)* | First-class | **LOSSY — disqualified** | Headless, easy to theme | Active (3.28.0, 2026-07-15) | MIT |
| Milkdown | 90 KB core *(bp)* | React adapter | **LOSSY — disqualified** (`remark-stringify`) | Themeable | 11.7k stars, 30 issues, 7.21.3 (2026-07-12) | MIT |
| `@pierre/trees` | not measured | First-class | **N/A — it is a file tree, not an editor** | Shiki + CSS custom props | beta.5, Apache-2.0 | Apache-2.0 |

## 4. "Always editable, no mode switch"

This is the requirement most likely to be misread, so to be precise: the owner's constraint
rules out a *view mode vs edit mode toggle*. It does not require WYSIWYG.

- **CodeMirror / Monaco / textarea** — natively always-editable. There is one surface; the
  caret is always live. There is no "click Edit" because there is no read-only state to leave.
  Syntax highlighting gives you the visual differentiation (headings bolder, frontmatter
  tinted, code spans monospaced) that makes it feel viewable, while every character stays
  directly editable. This satisfies the intent exactly.
- **Tiptap / Milkdown / Lexical** also have no mode switch, and additionally render markdown
  as formatted output. That is a nicer *reading* experience — and it is precisely the
  mechanism that destroys fidelity. You cannot have byte-faithful and fully-rendered from the
  same buffer.
- If rendered preview is later wanted, the safe pattern is CM6 + *decorations* — Obsidian-style
  inline live preview that styles the source in place without ever replacing the buffer. The
  `ixora` extension pack and `atomic-editor` both do this on CM6 today. Worth knowing the door
  is open; not worth building in v1.

## 5. Recommendation

**Use CodeMirror 6.** I recommend re-opening the rejection rather than routing around it —
the alternatives are each worse on an axis ccstack cares about more than whatever prompted
the rejection.

Reasoning:

1. **It is the only candidate that is both safe on fidelity and correctly sized.** Monaco is
   safe but 12–30x the bundle; the WYSIWYG family is disqualified outright.
2. **`yamlFrontmatter({content: markdown()})` is a built-in**, added to `@codemirror/lang-yaml`
   in April 2024 by the CodeMirror maintainer. ccstack's exact content shape — markdown with
   YAML frontmatter — is a first-class supported case, not something to hand-roll.
3. **172 KB gzipped, measured**, for the full real config. That is a reasonable, honest number
   for a local-first app, and it is the floor-with-features rather than a marketing number.
4. **Theming fits the monochrome design system.** CM6 ships essentially no visual opinion —
   `EditorView.theme` + `HighlightStyle` build the look from nothing, so there is no vendor
   aesthetic to override. This is the direct answer to "must not ship an opinionated look."
   Monaco is the opposite: it ships VS Code's chrome and you fight it.
5. **Sized right for a 400–1200px panel.** CM6 is a text editing primitive. Monaco assumes a
   full IDE viewport — minimap, breadcrumbs, gutters, peek widgets — and needs web workers
   plus `vite-plugin-monaco-editor` to build cleanly. That is a lot of machinery for a side
   panel showing a 200-line file.
5. **Right-sized as a primitive.** CM6 is a text editing primitive. Monaco assumes a full IDE
   viewport — minimap, breadcrumbs, gutters, peek widgets — and needs web workers plus
   `vite-plugin-monaco-editor` to build cleanly. That is a lot of machinery for a 200-line
   file. Note the panel is now confirmed resizable to `min(1200, 70vw)` (~137 monospace
   columns), so **width is no longer an argument against Monaco** — I am not leaning on it.
   The case against Monaco is now purely bundle weight, build complexity, and a stale React
   wrapper. CM6 wins on those three regardless of how wide the panel gets.

On the likely rejection reason: if CodeMirror was rejected on *looks*, that is fixable and is
the thing CM6 is best at — pair it with **Pierre's own published theme** (they ship a Shiki
color scheme) and you get the Pierre aesthetic on a fidelity-safe editor. If it was rejected
on *React integration awkwardness*, that is real but small: it is one `useEffect` that creates
an `EditorView` and one that reconciles external doc changes. I would write those ~60 lines
rather than take `@uiw/react-codemirror`, to avoid a wrapper in the critical path.

**Runner-up: plain `<textarea>` + a Shiki-highlighted `<pre>` overlay.** Genuinely reasonable
and I do not want to dismiss it — for 20–400 line files it is ~0 KB of editor framework,
perfectly faithful, and infinitely themeable. Take it if bundle size turns out to dominate.
What you lose: bracket/quote auto-close, undo grouping that understands tokens, find/replace,
code folding, multi-cursor, soft-wrap with correct indent continuation, large-doc
virtualization, and mobile/IME correctness — the last is the one that quietly bites. The
alignment between the transparent textarea and the highlight layer must be pixel-exact or the
caret drifts, and that breaks on font fallback and on tabs. Note **`react-simple-code-editor`
has not been committed to since 2024-07-04** — treat it as unmaintained and inline the ~80
lines yourself rather than depending on it.

**Do not use Monaco here.** It is the right tool for a full IDE and the wrong one for a
resizable side panel; the worker setup and multi-megabyte bundle buy features ccstack will
not use. Also flag: `@monaco-editor/react` last released 2025-02-13, ~17 months stale.

## 6. What I could not verify

- **Exact Monaco bundle size** — bundlephobia fails on `monaco-editor` (build too large to
  analyze). The 2–5 MB figure is cited from secondary sources, not measured by me. The
  conclusion does not depend on the precise value; every source agrees it is megabytes.
- **Whether Tiptap 3.28's newer bidirectional markdown is byte-faithful in practice.** I did
  not build a harness to test it, because its docs neither claim frontmatter support nor
  document normalization behavior. My disqualification rests on the architecture
  (ProseMirror schema + re-serialization) and on ProseMirror's own documented losses. If
  someone wants to challenge this, the test is: feed it the same hostile fixture I used
  against CM6 and diff the bytes. I would expect it to fail on the frontmatter alone.
- **`@pierre/trees` bundle size and full license terms in situ** — npm reports Apache-2.0, but
  I did not measure its built size or audit its peer dependency requirements.
- **Milkdown's exact `remark-stringify` configuration** — I confirmed the dependency and the
  design principle, not the specific normalization options it sets. The category judgment
  holds either way.

# claude-stack — Design Guidelines & Proposed System

> Part I distills verified rules from Apple HIG, Linear, Vercel Geist, Notion, and
> design-engineering craft (Emil Kowalski, Rauno Freiberg). Part II is the system we
> derive from them. Sources researched live 2026-07-20. This file becomes DESIGN.md
> in the app repo once approved.
>
> Product priority (owner-stated): **control surface first** — toggling/editing
> skills, MCP, hooks, plugins fast and unambiguously. Analytics is a later layer.
> Layout must be obvious; conventional excellence over novelty.

---

## Part I — Adopted rules (with sources)

### Layout & IA
- Compact left nav for object types; main region is **list → detail**, two levels max.
  Detail opens in place / as a panel, not a route away. [Linear]
- Progressive disclosure: surface the minimal control view; advanced depth (raw JSON,
  precedence chain, analytics later) sits one interaction behind. [Notion]
- Text/editor columns capped ~640–720px measure; tables/diffs may use full width. [Apple]
- Keyboard-first: ⌘K palette, j/k traversal, space toggles focused row, every primary
  action mouse-free. Biggest "feels pro" lever. [Linear]
- One grid; a single left edge runs the full column. Misalignment is the #1 amateur tell.

### Spacing
- 4px base, 8px rhythm: 4/8/12/16/24/32/48 only (Tailwind default scale). 8px within a
  group, 16px between groups, 24–32px between sections. [Geist/Apple]
- Dense rows 32–40px; panel padding 16px; hit targets ≥ 44px effective (pad, don't inflate).

### Typography
- ≤5 sizes: 12 (meta/labels) · 13 (UI default) · 14 (prose) · 16 (section) · 20 (page title).
- 3 weights max: 400 body · 500 emphasis · 600 headings. Weight carries emphasis, not size. [Apple]
- Line-height ~1.35 dense UI, 1.5 prose. Tabular numerals for all counts.
- Mono ONLY for machine text: file contents, diffs, paths, IDs, keybinds. Never for chrome. [Geist]

### Color
- ONE neutral ramp, 10 steps, with semantic bands by step number: 100–300 backgrounds
  (base/hover/active) · 400–600 borders (subtle/default/strong) · 700–800 solid fills ·
  900–1000 text (secondary/primary). Two canvas tokens (bg app / bg raised). [Geist — verified]
- Components consume **role tokens** (--bg, --border, --text-muted…), never raw steps.
  Dark mode = value remap of the same roles, designed (layered lightness), not inverted. [Geist/Apple]
- ONE accent, used only for: primary action, focus ring, selected state.
- Semantic colors limited to diff/status: green added · red removed/error · amber modified/warn.
- Contrast: ≥4.5:1 text, ≥3:1 UI, both themes. No pure #000/#FFF endpoints. [Apple/W3C]

### Surfaces & depth
- **1px borders over shadows** for separation (border = neutral 400–600 band). Shadows only
  for floating temporary layers (palette, menus, toasts): 2–3 soft layered passes. [Linear/Geist]
- Dark mode separates by background lightness, never shadow. [Geist/Apple]
- Radii: 6px controls/rows · 8px panels/cards · 12px modals/palette. Never mixed on one surface.
- Never border + shadow on the same element.

### States & motion
- Four visible states everywhere: hover (bg lift, alpha-neutral) · focus (2px accent ring,
  box-shadow not outline, never removed, never animated) · active (darker) · selected
  (accent-tinted bg + 2px left bar in lists). [Rauno/Linear]
- High-frequency & keyboard-initiated actions (toggle, row select, palette open): **no
  animation**. [Emil/Rauno — Raycast precedent]
- What does animate: panels/modals enter 200ms ease-out (scale from ≥0.97 + opacity, origin-
  aware), hovers 150ms ease, toasts 400ms ease. Ceiling 300ms. transform/opacity only.
  Strong curves: --ease-out: cubic-bezier(0.23,1,0.32,1). [Emil]
- Theme switch: no transition. prefers-reduced-motion respected. [Rauno]
- Optimistic UI on toggle/save; visible rollback on failure. Toggles act immediately, no
  confirm step. Disabled controls get inline reasons, not tooltips. [Rauno]
- Row hit areas have zero dead zones (pad the row, not the label). Icon-only controls carry
  aria-label. Dropdowns open on mousedown. [Rauno]

### Anti-rules (never)
- No drop-shadow on ordinary cards; no rainbow chrome; no second accent.
- No >5 text sizes / >3 weights; no centered body text; no full-width prose.
- No off-scale spacing values; no mixed radii; no misaligned edges.
- No removed focus rings; no font-weight change on hover (layout shift).
- No decorative/bouncy motion; no animating every state change; no theming metaphors
  (paper, ink, skins) — material is neutral, craft carries the identity.

---

## Part II — Proposed system (v1 tokens)

### Fonts
- **Geist Sans** (UI, all chrome and prose) · **Geist Mono** (code, diffs, paths, IDs).
  Free, variable, built for dev tools. Self-hosted via fontsource.

### Type scale
| Token | Size/LH | Weight | Use |
|---|---|---|---|
| text-xs | 12/16 | 400 | meta, badges, keybinds |
| text-ui | 13/18 | 400 | default UI, list rows |
| text-body | 14/21 | 400 | prose, descriptions |
| text-title | 16/22 | 600 | section titles |
| text-page | 20/26 | 600 | page title |

### Neutrals (role tokens; light → dark values)
| Role | Light | Dark |
|---|---|---|
| --bg-app | #FAFAFA | #0A0A0B |
| --bg-raised | #FFFFFF | #141415 |
| --bg-hover | #F2F2F3 | #1D1D1F |
| --bg-active | #EBEBEC | #232326 |
| --border-subtle | #EBEBEC | #232326 |
| --border | #E0E0E2 | #2E2E31 |
| --border-strong | #C9C9CC | #3E3E42 |
| --text | #1A1A1E | #EDEDEF |
| --text-muted | #6E6E76 | #A0A0A8 |
| --text-faint | #9B9BA3 | #6E6E76 |

### Accent & semantics — DECIDED: Vercel-style dark monochrome
- **Dark is the default theme.** Light is the secondary mapping of the same roles.
- **No accent hue.** Primary action = high-contrast neutral fill (--primary: #EDEDEF text
  #0A0A0B on dark; inverted on light) — the Vercel white-button-on-black move. Selected =
  --bg-active + 2px left bar in --text. Hierarchy is grays only.
- The ONLY hues in the app: focus ring #0070F3 (accessibility convention), and diff/status
  semantics — --ok #4ADE80/#16A34A · --danger #F87171/#DC2626 · --warn #FBBF24/#D97706
  (dark/light), confined to diff views, destructive actions, effect-status warnings.

### Linear-verified refinements (production tokens, static.linear.app)
- Hairlines: 1px, **0.5px on retina** (min-device-pixel-ratio:2).
- Shadow tiers (floating layers only): tiny 0 1px 1px #00000017 · low 0 1px 4px -1px #00000017 ·
  medium 0 3px 12px #00000017 · high 0 7px 24px #0000000f.
- Motion: buttons .16s cubic-bezier(.25,.46,.45,.94); tooltips .12s, scale .9→1; active/press
  always pairs transform scale(.97) with brightness — never color alone.
- z-index tokenized: dialog 700, toast 800, command-menu 650→ raised above content tiers;
  no ad-hoc z-index anywhere.
- Text hierarchy is 4 steps of lightness (primary/secondary/tertiary/quaternary), never hue.

### Layout model (control-first)
- **Frame:** left nav 240px (Skills · Agents · MCP · Hooks · Plugins · Settings · Memory;
  scope selector pinned at top of nav; ⌘K hint at bottom) + main region. Nav placement
  pending owner decision (left nav vs top tabs).
- **List view:** page header (title, count, search, primary action) over a bordered list on
  raised bg. Row 36px: [toggle] [name 13/500] [scope+state badges] [effect-status] [⋯].
  Overridden items: one row per winning value with a quiet "overrides global" badge —
  precedence chain expandable in detail, not drawn in the list.
- **Detail:** right panel 480px for quick view/toggle context; full editor route (CodeMirror,
  720px measure) for editing; diff/apply screen full-width, green/red/amber only there.
- **Effect-status honesty:** every mutating control shows how it takes effect — instant ·
  /reload-plugins · new session — as a quiet neutral chip, elevated to amber only when a
  restart is pending.

### Detail panel pattern (approved direction)
- Selecting a row opens a **400px right panel** (list stays visible and interactive; Esc closes).
  Full-screen editor route only for long editing sessions (⏎ from panel).
- Panel anatomy, top to bottom:
  1. **Header**: object name + source chip + close.
  2. **Enabled per scope** — the killer control: one toggle row per scope (Global, each
     linked project), with inheritance shown as quiet text ("inherits global" / "local override").
  3. **Frontmatter as form**: description input, manual-only checkbox, tool restrictions,
     model override — validated fields, not raw YAML.
  4. **File utilities**: mono path, Open in editor · Copy path · Adopt into truth repo ·
     Disable everywhere (danger).
  5. **Content peek**: read-only preview with fade, ⏎ opens full editor.
  6. **Sticky footer**: Save (primary) · Discard · effect-status ("applies on /reload-plugins").
- Same anatomy applies to agents/hooks/MCP/plugins with surface-appropriate sections
  (hooks: matcher + event + command; MCP: transport + env + auth status; plugins: version,
  marketplace, provided items).

### Identity
- Wordmark in nav top: 16px rounded square mark ("cs" in Geist Mono on --text) + "claude-stack"
  14/600. Monochrome — identity comes from the mark + discipline, not color.

### Decisions log
| Date | Decision | Rationale |
|---|---|---|
| 2026-07-20 | Conventional-excellence reset; notebook concept dropped | Owner rejected decorative theming as slop |
| 2026-07-20 | Geist-band neutral model, borders-over-shadows, keyboard-first | Research: Geist/Linear/Apple verified |
| 2026-07-20 | Control-first layout; analytics deferred | Owner priority |
| 2026-07-20 | Compact left nav (240px) with pinned scope selector | Owner decision D6 |
| 2026-07-20 | Dark-first, Vercel-style monochrome grading; no accent hue | Owner decision D7 |
| 2026-07-20 | Linear production tokens adopted (hairlines, shadows, motion) | Verified from static.linear.app |

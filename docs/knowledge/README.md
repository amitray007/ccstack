# Knowledge base — one doc per sidebar object

> A clean, per-object knowledge base for every surface ccstack manages. This is the **"what is
> this and how do we handle it"** layer. For the dense, binary-verified schema reference, see the
> matching `docs/formats/<object>.md` — each doc links back to its source.
>
> Every fact here traces to `docs/formats/` (verified against Claude Code 2.1.215) or to a numbered
> decision in `docs/decisions.md`. Nothing is invented. Personal and project identifiers in
> examples are anonymized without changing the underlying behavior.

## The objects, by nav group

Grouped as the nav groups them (`docs/render-nav.html`).

| Group | Objects |
|---|---|
| **Capabilities** | [skills](skills.md) · [plugins](plugins.md) · [commands](commands.md) · [agents](agents.md) · [workflows](workflows.md) |
| **Connections** | [mcp](mcp.md) · [lsp](lsp.md) · [monitors](monitors.md) · [channels](channels.md) |
| **Behaviour** | [hooks](hooks.md) · [permissions](permissions.md) · [memory](memory.md) · [model](model.md) |
| **Appearance** | [output-styles](output-styles.md) · [statusline](statusline.md) · [themes-keybindings](themes-keybindings.md) |
| **System** | [settings](settings.md) · [marketplaces](marketplaces.md) · [worktrees](worktrees.md) |

Managed [policy](policy.md) remains a read-only provenance reference. It intentionally has no
dedicated sidebar page.

## The three tiers (why they matter)

Every object is one of three tiers — the classification the scanner enforces in the type system,
because a wrong tier is a data-loss bug (`plan.md` R2):

- **Editable config** — ccstack owns the write path; every change is dry-run diffed first.
- **Read-only policy** — managed settings; rendered locked, never editable.
- **Runtime (Claude writes)** — display only; never written, never deleted.

## Effect-timing vocabulary

What happens after a change, shown as an honest chip on every mutating control:

- **live** — applies immediately (settings are watched)
- **reload** — needs `/reload-plugins` or a plugin reload
- **new session** — takes effect only in a fresh session

## Doc template

Each object doc follows the same shape, so they are scannable side by side:

1. **One-liner** — what it is · tier · effect timing
2. **What it is** — user-facing, plain language
3. **Where it lives** — files, locations, scopes
4. **Configuration** — the key fields (summary, not the full schema)
5. **How ccstack handles it** — tier, effect timing, control mechanism, read vs write
6. **Honest constraints** — the gotchas research surfaced
7. **Build status** — researched / built / pending
8. **Source** — the `formats/` doc and any decisions

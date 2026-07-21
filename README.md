# ccstack

Local-first control surface for managing Claude Code configuration. The current build focuses
on Skills across global (`~/.claude`) and project (`.claude/`) scopes.

> **Project status:** early development. Skills management is usable; Agents, MCP servers,
> Hooks, Plugins, Settings, and Memory are planned but are not complete management surfaces yet.

## Current capabilities

- Discover personal, project, and installed-plugin skills, grouped by source.
- Switch between the global view and a selected project; project scope shows project-owned
  skills only.
- Search, inspect, create, edit, rename, and delete personal or project skills.
- Enable or disable individual skills and whole skill-source groups, including supported
  plugin-skill overrides.
- Use keyboard navigation, source-level controls, undo feedback, and a wrapping text editor.
- Select a project with Finder on macOS or paste an absolute path on any supported platform.

## Requirements

- [Bun](https://bun.sh/)
- A Claude Code configuration to manage (ccstack also works with an empty config directory)

The native Finder picker is macOS-only. Manual project-path selection remains available on
other platforms.

## Run locally

```bash
bun install
bun run dev
```

Open [http://localhost:5273](http://localhost:5273). To develop against a fixture instead of
your real Claude Code configuration:

```bash
CLAUDE_CONFIG_DIR=./fixtures/golden-tree/user bun run dev
```

## Build and verify

```bash
bun run build
bun test
bun run typecheck
bun run lint
```

`bun run build` writes the web bundle to `app/server/dist-web/` and the compiled server artifact
to `dist/ccstack`.

## Local-first and safety

ccstack runs on localhost and treats Claude Code's existing files as the source of truth. It
does not require a hosted service. Writes use validated diff/apply operations and are restricted
to the relevant Claude Code configuration paths, but they can still change your live setup.
Use `CLAUDE_CONFIG_DIR` with a fixture or backup when evaluating write operations.

For implementation details and design constraints, start with
[`docs/spec.md`](docs/spec.md), [`docs/decisions.md`](docs/decisions.md), and
[`DESIGN.md`](DESIGN.md).

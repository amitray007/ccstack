# Contributing to ccstack

Thanks for helping improve ccstack. Contributions should preserve its local-first model, explicit
scope boundaries, and review-before-write safety guarantees.

## Before you start

- Search existing issues before opening a new one.
- Use a focused issue or pull request for each change.
- For configuration behavior, read [`docs/spec.md`](docs/spec.md) and
  [`docs/decisions.md`](docs/decisions.md) first.
- Report security-sensitive findings through [`SECURITY.md`](SECURITY.md), not a public issue.

## Development setup

ccstack uses Bun 1.3.10, TypeScript, React, and Vite.

```bash
git clone https://github.com/amitray007/ccstack.git
cd ccstack
bun install --frozen-lockfile
CLAUDE_CONFIG_DIR=./fixtures/golden-tree/user bun run dev
```

The development UI is available at [http://localhost:5273](http://localhost:5273).

Use a fixture-backed `CLAUDE_CONFIG_DIR` while developing write operations. Do not test mutations
against your personal `~/.claude` configuration.

## Making changes

- Keep behavior scoped to either global or project configuration unless the product contract
  explicitly requires both.
- Preserve unknown fields, comments, formatting, and round-trip behavior wherever the underlying
  format permits it.
- Present a diff or review step before applying a mutation.
- Add focused tests for behavior changes and regression fixes.
- Include screenshots for visible UI changes.
- Use Conventional Commit prefixes such as `feat:`, `fix:`, `docs:`, `test:`, or `chore:`. Release
  Please uses these commits to prepare releases and changelogs.

Do not edit `CHANGELOG.md` for normal changes; the release pull request maintains it.

## Validation

Run the complete repository check before opening a pull request:

```bash
bun run check
```

This runs linting, TypeScript checks, tests, and both production builds. When changing the CLI,
also verify:

```bash
./dist/ccstack --version
./dist/ccstack --help
```

## Pull requests

Explain the problem and the reason for the chosen solution, not only the files changed. Call out:

- affected global or project scopes;
- configuration files that may be written;
- reload or new-session requirements;
- tests and manual checks performed;
- known limitations or deferred follow-ups.

Maintainers may ask for a smaller change if a pull request mixes unrelated behavior.

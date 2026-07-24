# Releasing ccstack

ccstack ships as four standalone Bun executables: macOS and Linux builds for
Arm64 and x64. The source repository keeps the same artifacts for provenance,
while the public `amitray007/homebrew-tap` release hosts copies that Homebrew
can download without access to the private source repository.

## Release layout

For version `X.Y.Z`, the release workflows create:

- tag `ccstack-vX.Y.Z` and a GitHub release in `amitray007/ccstack`;
- four `ccstack-X.Y.Z-<os>-<arch>.tar.gz` files plus `SHA256SUMS`;
- the same files on the public Homebrew tap release;
- `Formula/ccstack.rb` in the tap with per-platform URLs and checksums;
- the ccstack install, upgrade, and formula entries in the tap README.

Each archive contains one self-contained `ccstack` executable. It includes the
Bun runtime, server, dependencies, and compiled web interface, so Homebrew does
not need to install Bun.

## One-time repository setup

1. In the ccstack repository Actions settings, allow GitHub Actions to create
   pull requests. Release Please uses the repository `GITHUB_TOKEN` to maintain
   the release pull request.
2. Create a fine-grained GitHub token with Contents read/write access only to
   `amitray007/homebrew-tap`.
3. Add that token to the ccstack repository as the Actions secret
   `HOMEBREW_TAP_TOKEN`.

Do not use a broad personal access token. The release workflow needs no other
long-lived credential.

## Cut a release

Release Please derives versions from Conventional Commits on `main`. It opens
or updates a release pull request containing the package version and changelog.
Merging that pull request creates the ccstack tag and release, packages all four
binaries, mirrors them to the public tap, and updates the formula.

After the workflow succeeds, verify a clean install:

```sh
brew update
brew install amitray007/tap/ccstack
ccstack --version
ccstack doctor
ccstack --no-open
ccstack stop
```

Publishing is retry-safe: existing release assets are replaced, and an
already-current formula creates no extra tap commit. To retry an existing tag:

```sh
gh workflow run release.yml -f tag=ccstack-vX.Y.Z
```

## Build artifacts locally

Run all checks and package every supported target:

```sh
bun install --frozen-lockfile
bun run check
bun run release:package X.Y.Z
```

To package one target while iterating:

```sh
bun run release:package X.Y.Z --target darwin-arm64
```

Artifacts are written to the ignored `release/` directory. The packaging step
refuses to run unless its version matches `package.json`.

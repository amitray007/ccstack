# Format reference — Plugin dependencies and relevance

> Validated against Claude Code **2.1.215** on this machine, 2026-07-20.
> Method: official docs (`/en/plugin-dependencies`, `/en/plugin-relevance`,
> `/en/discover-plugins`) + `strings -a` against the 2.1.215 Mach-O binary + the live
> corpus under `/Users/maverick/.claude/plugins/`.
> **Where docs and reality disagree, reality is recorded and called out in §8.**
>
> Everything was read-only. No plugin was installed, enabled, disabled, or pruned.
>
> Closes the plugin-dependencies and plugin-relevance gaps in
> `docs/surface-inventory.md` §2.3.
>
> Companion doc: `plugins.md` (manifest schema, `enabledPlugins` tri-state, install
> records), `marketplaces.md` (`marketplace.json` schema, trust). This document extends
> `plugins.md` §7.3 and §7.6 rather than restating them.

Doc sources:
- https://code.claude.com/docs/en/plugin-dependencies (primary)
- https://code.claude.com/docs/en/plugin-relevance (the `relevance` block)
- https://code.claude.com/docs/en/plugins-reference (manifest schema)

---

## 1. Why this changes ccstack's core question

`plugins.md` establishes that a per-scope plugin toggle is a **tri-state** control
(on / off / inherit). Dependencies change what that control *means*:

> **"Is it safe to disable this plugin?" is no longer a per-plugin question.
> It is a graph question.**

Concretely, enabling a plugin **enables others**, and disabling one can be **refused
outright** because something else needs it. Neither effect is visible from the plugin's
own row. A toggle that shows only the plugin the user clicked is showing less than the
truth — and ccstack's entire premise is that the CLI already hides this.

Both behaviors require **v2.1.143 or later**; this machine runs 2.1.215.

---

## 2. Declaring dependencies

### 2.1 In `plugin.json`

Binary schema, verbatim:

```js
dependencies: S.array(mKm()).optional().describe(
  `Plugins that must be enabled for this plugin to function. Bare names (no "@marketplace") are resolved against the declaring plugin's own marketplace.`)
```

The array element type (`mKm`), also verbatim from the binary:

```js
S.union([
  S.string()
    .regex(fKm, "Dependency must be a plugin name, optionally qualified with @marketplace")
    .transform((e) => e.replace(/@\^[^@]*$/, "")),
  S.object({
    name:        S.string().min(1).regex(/^[A-Za-z0-9][-A-Za-z0-9._]*$/),
    marketplace: S.string().min(1).regex(/^[A-Za-z0-9][-A-Za-z0-9._]*$/).optional()
  }).loose()
   .transform((e) => e.marketplace ? `${e.name}@${e.marketplace}` : e.name)
])
```

Three facts the prose docs do not make explicit, all High confidence:

1. **The string form accepts an `@marketplace` qualifier.** The docs present the string
   form as *"a bare string with only the plugin name"* and route cross-marketplace
   through the object form's `marketplace` field. The binary accepts
   `"audit-logger@acme-shared"` directly. Both forms normalize to the same
   `name@marketplace` string.
2. **The object form is `.loose()`** — unknown keys are preserved, not rejected. Consistent
   with `plugins.md`'s rule that readers must preserve unknown keys byte-faithfully.
3. **`name` and `marketplace` are regex-constrained**: `^[A-Za-z0-9][-A-Za-z0-9._]*$`.
   Must start alphanumeric; then alphanumerics, hyphen, dot, underscore. **No `@` inside
   either field**, so the object form cannot smuggle a qualifier through `name`.

The documented shape:

```json
{
  "name": "deploy-kit",
  "version": "3.1.0",
  "dependencies": [
    "audit-logger",
    { "name": "secrets-vault", "version": "~2.1.0" }
  ]
}
```

| Field | Type | Req | Semantics |
|---|---|:--:|---|
| `name` | string | **yes** | Plugin name. Resolves within the declaring plugin's **own marketplace** by default |
| `version` | string | no | A **semver range** (npm `semver` syntax): `~2.1.0`, `^2.0`, `>=1.4`, `=2.1.0`, hyphen and comparator ranges. Fetched at the **highest tagged version** satisfying the range |
| `marketplace` | string | no | Resolve `name` in a different marketplace. **Blocked** unless allowlisted — §2.3 |

**Pre-release versions** (`2.0.0-beta.1`) are excluded unless the range opts in with a
pre-release suffix such as `^2.0.0-0`. Standard npm-semver behavior, easy to get wrong.

> Curiosity worth recording: the string transform strips a trailing `@^…` pattern
> (`.replace(/@\^[^@]*$/, "")`). That looks like tolerance for an npm-style
> `name@^1.2.3` spelling — the constraint is **discarded**, not honored. If a plugin
> author writes `"secrets-vault@^2.1.0"`, they get an **unversioned** dependency and no
> error. ccstack should flag that spelling as a silent constraint loss.
> Confidence: **Medium** — the regex transform is unambiguous, but its intent is inferred.

### 2.2 In marketplace entries

The same `dependencies` array is valid on a plugin's entry in `marketplace.json`:

```json
{
  "name": "acme-tools",
  "owner": { "name": "Acme" },
  "allowCrossMarketplaceDependenciesOn": ["acme-shared"],
  "plugins": [
    {
      "name": "deploy-kit",
      "source": "./deploy-kit",
      "dependencies": [
        { "name": "audit-logger", "marketplace": "acme-shared" }
      ]
    }
  ]
}
```

`plugins.md` §2.2 establishes the general rule that **the marketplace entry name wins
over `plugin.json`'s `name`** when they differ. Whether the same precedence holds for
`dependencies` (entry wins) or whether the two arrays union is **not documented and was
not probed** — see §10.

### 2.3 Cross-marketplace dependencies are blocked by default

> By default, Claude Code **refuses to auto-install** a dependency living in a different
> marketplace than the plugin declaring it. *"This prevents one marketplace from silently
> pulling in plugins from a source you have not reviewed."*

To permit it, the **root marketplace** maintainer adds the target to
`allowCrossMarketplaceDependenciesOn` in `marketplace.json`. Confirmed in the binary
(4 occurrences).

Critical scoping rule:

> **The root marketplace is the one hosting the plugin the user is installing, and only
> its allowlist is consulted — trust does not chain through intermediate marketplaces.**

So A→B→C requires A's marketplace to allowlist *both* B's and C's marketplaces. A
transitive-trust model would be a security hole; this is deliberately not one.

Failure mode: install fails with a **`cross-marketplace`** error naming the field to
set. Users can sidestep it by installing the dependency manually first, which satisfies
the constraint without changing the allowlist.

> **ccstack security-relevant surface.** `allowCrossMarketplaceDependenciesOn` is a
> trust delegation: it lets marketplace X pull code from marketplace Y into the user's
> machine. ccstack must render it with the same weight as `strictKnownMarketplaces` and
> the marketplace trust gate (`marketplaces.md`), **not** as an ordinary metadata field.
> ccstack should never write it — it belongs to the marketplace author, not the user.

### 2.4 Bundle plugins

A manifest may consist of only `name` plus `dependencies` — installing it pulls in the
whole set. A legitimate packaging pattern for curated team toolkits:

```json
{
  "name": "backend-standard",
  "version": "1.0.0",
  "description": "Standard plugin set for backend engineers",
  "dependencies": [
    "secrets-vault",
    "deploy-kit",
    { "name": "db-migrate", "version": "^3.0" },
    "oncall-runbook"
  ]
}
```

Rollout note: auto-update is **off by default for non-Anthropic marketplaces**, so a
bundle gaining a new dependency reaches engineers only via marketplace auto-update
opt-in, or `claude plugin update <bundle>` followed by `/reload-plugins`.

> A bundle plugin is **indistinguishable from an ordinary plugin in `enabledPlugins`** —
> one key, one boolean, N plugins actually enabled. ccstack should label a
> dependencies-only manifest as a **bundle** in the UI; it is the case where a single
> toggle has the largest hidden blast radius.

---

## 3. Resolution and auto-install

### 3.1 When resolution happens

| Trigger | Behavior |
|---|---|
| `claude plugin install <plugin>` | Resolves and installs dependencies automatically; **lists which were added** at the end of install output |
| `/reload-plugins` | Reinstalls a missing dependency — **only if its marketplace is already configured** |
| Background plugin auto-update | Same |
| Re-running `claude plugin install` on the dependent | Resolves outstanding missing dependencies |
| `claude plugin marketplace add <mkt>` | Resolves any outstanding dependencies that were waiting on that marketplace |

### 3.2 When the dependency's marketplace is not configured

> **"Dependencies from a marketplace you have not added are left unresolved."**

Unpacked, this is a **stable, silent, self-healing-later** state:

- The dependent plugin is **disabled** with a `dependency-unsatisfied` error (§5).
- Nothing retries on a timer in a way that can succeed — the marketplace is absent.
- The moment the marketplace is added (`claude plugin marketplace add`), resolution
  completes automatically.
- The error surfaces in `claude plugin list` and the `/plugin` Errors tab, **not** as a
  startup failure.

> **This is a first-class ccstack state**, not an error to hide: *"plugin X is installed
> but inert; it needs marketplace Y, which you have not added."* It is exactly the
> class of invisible drift `formats/README.md` §1.5 documents for orphan
> `enabledPlugins` keys — and it has the same remedy shape (add the marketplace, or
> remove the plugin).

### 3.3 Version resolution runs on git tags

Constraints resolve against **git tags on the marketplace repository**, using the
convention:

```
{plugin-name}--v{version}          e.g.  secrets-vault--v2.1.0
```

`claude plugin tag --push` derives the tag from the manifest and the marketplace entry;
it validates plugin contents, checks that `plugin.json` and the marketplace entry agree
on the version, requires a clean working tree under the plugin directory, and refuses if
the tag exists.

Resolution: list the marketplace's tags → filter to `secrets-vault--v*` → fetch the
highest version satisfying the range. **If no matching tag exists, the dependent plugin
is disabled with an error listing the available versions** (`no-matching-tag`).

Details that matter for a UI showing versions:

- The `--v` separator is parsed as a **prefix match on the full plugin name**, so plugin
  names containing hyphens work correctly.
- **The resolved tag's semver is recorded separately from `plugin.json`'s `version`**,
  and constraint checks use the tag actually fetched — even if `plugin.json` at that
  commit is stale. So a plugin can legitimately show two different versions, and the
  tag is authoritative for constraint purposes.
- The cache directory name for a tag-resolved install includes a **12-character
  commit-SHA suffix**, so a force-moved tag produces a fresh cache dir rather than
  reusing stale content.
- **Local-folder marketplaces** resolve tags the same way **when the folder is a git
  repo** — requires 2.1.196+. A non-git local folder has no tags at all, so a
  constrained dependency loads only if the folder copy happens to satisfy the range.
- **npm marketplace sources**: the constraint does **not** control which version is
  fetched (tag resolution is git-only). It is still **checked at load time**, and the
  dependent is disabled with `dependency-version-unsatisfied` on mismatch.

> **ccstack cannot compute the resolved version from local files alone.** It requires
> the marketplace's git tag list. ccstack should read the recorded resolved version from
> the install record and treat *predicting* a resolution as out of scope.

### 3.4 How multiple constraints combine

When several installed plugins constrain the same dependency, Claude Code **intersects
their ranges** and resolves to the highest version satisfying all.

| Plugin A | Plugin B | Result |
|---|---|---|
| `^2.0` | `>=2.1` | One install at the highest `2.x` tag at or above `2.1.0`. **Both load** |
| `~2.1` | `~3.0` | **Install of plugin B fails** with `range-conflict`. Plugin A and the dependency stay as they were |
| `=2.1.0` | none | Dependency **held** at `2.1.0`. Auto-update skips newer versions while A is installed |

Auto-update fetches a constrained dependency at the highest tag satisfying **every**
installed plugin's range, so it keeps updating *within* the allowed window. If no tag
satisfies all ranges, auto-update **skips** that dependency and lists the skip in the
`/plugin` Errors tab, naming the constraining plugin.

**Uninstalling the last plugin that constrains a dependency releases the hold** — it
resumes tracking its marketplace entry on the next update. A version can therefore move
as a side effect of removing an *unrelated* plugin. Worth surfacing.

---

## 4. Enable / disable — the hazard

**This is the section that changes ccstack's plugin screen.**

### 4.1 Enabling is transitive, and it WRITES

> *"When you enable a plugin, Claude Code also enables its dependencies at the same
> scope. If a dependency has its own dependencies, Claude Code enables those too."*

The success message lists what else was enabled. Refusal conditions:

| Condition | Result |
|---|---|
| A dependency is **not installed** | Enable **fails**, printing the `claude plugin install` command for each missing dependency |
| A dependency is **blocked by org plugin policy** | Enable **fails**, naming the blocked dependency |
| A dependency is `false` at a **higher-precedence scope** than the target | Enable **fails**. Fix by enabling it at that scope, or `--scope` to write there |
| All dependencies installed and allowed | Enable **succeeds**, writing `true` for the plugin **and each dependency** not already enabled at the target scope |

**Connecting to `plugins.md` §7.3.** That section lists, as decider #2 for a plugin with
no explicit opinion:

> *"a dependency requirement — when a plugin is required by another active plugin,
> Claude Code **writes `true`** for it at install/enable time, giving it an explicit
> setting"*

The dependency docs confirm this and sharpen it in two ways:

1. **It overrides `defaultEnabled: false`.** *"This holds even when a dependency sets
   `defaultEnabled: false` in its manifest, because Claude Code writes an explicit
   `true` for it."* The same applies at install time.
2. **The write is permanent.** `plugins.md` §7.3 decider #1: once an `enabledPlugins`
   entry exists, it *"persists across updates and reinstalls — changing `defaultEnabled`
   in a later release will not flip the user."*

> **Together these produce a real, non-obvious hazard.** Enabling plugin A silently
> converts dependency B from *"absent — defer to `defaultEnabled`"* into
> *"explicit `true`, permanently"*. Later removing A does **not** revert B: the explicit
> `true` outlives the reason it was written. B is now enabled forever, by a decision the
> user never consciously made, in a file ccstack shows as the user's intent.
>
> This is exactly the tri-state deferral-vs-override distinction `plugins.md` §7.3 calls
> *"the whole game"* — and dependency resolution is a **machine writer** that collapses
> deferral into override behind the user's back.
>
> Confidence: **High** — both halves are explicitly documented; the composition is
> deductive and each step is stated.

### 4.2 Disabling is REFUSED — the headline fact

> *"When you disable a plugin, Claude Code refuses if another enabled plugin still
> depends on it. The error names the plugins that depend on it and gives you a chained
> command that disables them in the right order, ending with the one you asked for."*

Confirmed in the binary — the error template, verbatim:

```js
`is still required by ${A.join(", ")}. Disable ${St(A.length,"that plugin","those plugins")} first${k}`
```

Note `reverseDependents: A` in the same expression — Claude Code computes a **reverse
dependency set** internally. The documented rendering:

```text
secrets-vault is still required by deploy-kit. Disable that plugin first, or
disable everything together: claude plugin disable deploy-kit@acme-tools && claude plugin disable secrets-vault@acme-tools
```

**Two distinct answers to "what happens if plugin A depends on B and the user disables B":**

| Path | Outcome |
|---|---|
| **Via `claude plugin disable B`** (2.1.143+) | **Refused.** Nothing changes. Error names dependents and offers a chained command |
| **By editing `enabledPlugins` directly** — writing `"B": false` into a settings file | **No refusal exists.** Nothing validates a hand-edited settings file. On the next load, **A is disabled** with a `dependency-unsatisfied` error |

**The second row is the one that matters, because it is the path ccstack takes.**
`plugins.md` §7.6 already recommends writing settings files directly rather than
shelling out to the CLI — for good reasons (the CLI auto-detects scope and acts
implicitly, defeating the dry-run contract). But that choice means **ccstack bypasses
the exact guard rail that makes disabling safe.**

> **This is the central finding of this document.** ccstack's chosen write path has no
> dependency guard. It must implement the guard itself, or it will let a user break a
> plugin with one click and discover it at the next session start.
>
> Confidence: **High.** The refusal is documented as CLI behavior; settings files have
> no validator (established throughout this corpus — no CLI oracle exists for merged
> settings, `merge-semantics-tests.md` §8.6); and `dependency-unsatisfied` is documented
> as covering *"installed but disabled"*, not just "not installed".

Pre-2.1.143 behavior, for completeness: earlier versions enabled/disabled only the named
plugin and surfaced `dependency-unsatisfied` on the next load — i.e. exactly what direct
settings editing does today.

### 4.3 What ccstack must warn about before a disable

A required pre-write check, ranked by severity:

| # | Check | Warning | Severity |
|---|---|---|---|
| 1 | **Reverse dependencies**: is any *enabled* plugin declaring a dependency on the target? | *"Disabling B will break A, which depends on it. A will be disabled with a `dependency-unsatisfied` error at the next session."* Offer to disable the closure in order | **Blocking** |
| 2 | **Bundle**: is the target a dependencies-only manifest? | *"This is a bundle. Disabling it does **not** disable the N plugins it pulled in — they carry their own explicit `true`."* | **High** |
| 3 | **Transitive enable on the way in**: will enabling write `true` for other plugins? | *"Enabling A will also enable B and C at this scope, permanently, overriding their `defaultEnabled: false`."* List them | **High** |
| 4 | **Scope conflict**: is a dependency `false` at a higher-precedence scope? | *"B is disabled at <scope>, which outranks the scope you are writing. A will not load."* | **High** |
| 5 | **Constraint release**: is the target the last plugin constraining a dependency's version? | *"Removing A releases the hold on B at `=2.1.0`; B will resume tracking its marketplace and may update."* | Medium |
| 6 | **Orphaned dependencies**: after uninstall, which auto-installed deps have no remaining requirer? | Offer `claude plugin prune --dry-run` | Low |

Check 1 is not optional. It is the guard the CLI provides and the settings-file path does
not.

**Computing the graph.** ccstack must read `dependencies` from every installed plugin's
`plugin.json` **and** every marketplace entry, build the forward graph, invert it, and
intersect with the *effective* `enabledPlugins` (per `plugins.md`'s tri-state resolution,
at the correct cwd). Reverse edges only count when the dependent is **effectively
enabled** — a disabled dependent blocks nothing.

`plugins.md` §7.6 already states the requirement — *"ccstack must compute the dependency
closure and present it in the dry-run, not discover it from a failed command."* This
document supplies the semantics it needs.

### 4.4 Pruning orphans

Auto-installed dependencies **stay on disk** after their requirers are uninstalled.

```bash
claude plugin prune            # user scope, confirms first
claude plugin prune --dry-run  # list only
claude plugin uninstall deploy-kit --prune
```

- `--scope project|local` targets another scope; `-y` skips confirmation.
- **When stdin or stdout is not a TTY, prune lists orphans and removes nothing unless
  `-y`** — important, since ccstack would shell out non-interactively.
- **Only auto-installed plugins are ever pruned.** Plugins the user installed themselves
  are never touched.
- `Nothing to prune` with a reason is the **expected** output on a clean install, not an
  error (2.1.121+).

> `--dry-run` makes `claude plugin prune` one of the few **safe, useful CLI oracles** in
> this whole corpus. ccstack should shell out to it read-only to populate an "orphaned
> dependencies" view, and never pass `-y`.

---

## 5. Error codes

Surfaced in `claude plugin list` and `/plugin` as prose, not literal codes.
**Claude Code disables the affected plugin until resolved.** All four confirmed present
in the 2.1.215 binary (occurrence counts in parentheses).

| Code | Binary | Meaning | Resolution |
|---|:--:|---|---|
| `dependency-unsatisfied` | 12 | A declared dependency is **not installed, or installed but disabled** | Run the printed `claude plugin install`; or add the marketplace; or enable the dependency |
| `range-conflict` | 5 | Version requirements cannot be combined: no version satisfies all ranges, invalid semver syntax, or ranges too complex to intersect | Uninstall/update a conflicting plugin, fix the `version` string, simplify long `\|\|` chains, or ask upstream to widen |
| `dependency-version-unsatisfied` | 6 | The installed dependency's version is outside this plugin's range | `claude plugin install <dep>@<marketplace>` to re-resolve against all current constraints |
| `no-matching-tag` | 4 | No `{name}--v*` tag satisfies the range | Check upstream tagging, or relax the range |
| `cross-marketplace` | 5 | Dependency in another marketplace, not allowlisted | Add to `allowCrossMarketplaceDependenciesOn`, or install the dependency manually first |

**Machine-readable access:**

```bash
claude plugin list --json     # plugins with problems carry an `errors` field
```

Plugins that loaded cleanly **omit** the field. This is a genuine oracle and one of the
few in this corpus — ccstack should use it, read-only, to populate a dependency-health
view rather than re-deriving error states itself.

> Note the asymmetry with §3.3: `--json` tells ccstack what **is** broken, but cannot
> tell it what **would** break. Prediction (check 1 in §4.3) still has to be computed
> from the graph.

---

## 6. The `relevance` block (v2.1.152+)

A separate feature that shares this surface: marketplace-declared plugin **suggestions**.

### 6.1 Schema

Lives on a plugin's entry in `marketplace.json`. Binary schema:

```js
relevance: S.preprocess(
  (e) => typeof e === "object" && e !== null && !Array.isArray(e) ? e : void 0,
  a1n().optional()
).describe(`Declares when this plugin is relevant to the user's work. Consumed by the spinner tip ("Working with {topic}?"), session-start auto-suggest, and marketplace browse ranking.`)
```

The `S.preprocess` wrapper means **a non-object `relevance` becomes `undefined`** rather
than failing the marketplace parse — deliberate forward-compatibility.

| Field | Type | Description |
|---|---|---|
| `topic` | string | Optional. Fills *"Working with **topic**?"*. Defaults to the plugin name with each hyphen segment capitalized. **Max 64 chars.** Not used by the session-start notification |
| `signals` | object | Matchers. **At least one signal required** for the plugin to be suggestible |

### 6.2 `relevance.signals`

| Signal | Type | Matching | Limits | Version |
|---|---|---|---|---|
| `cwd` | string[] | Globs vs the session working dir. Matched as absolute path **and**, inside a git repo, relative to repo root. Forward-slash normalized, **case-insensitive**. Every pattern matches the dir and everything under it, so `infra`, `infra/`, `infra/**` are identical. **The only signal that can match at session start** | 10 patterns × 256 chars | 2.1.153+ |
| `cli` | string[] | Command names from shell commands run this session. **Exact match.** One name per shell invocation: first token after leading env assignments and `sudo`. **Compound commands contribute only the leading command** — `cd infra && terraform plan` records `cd`, not `terraform` | 10 × 64 chars | 2.1.152+ |
| `hosts` | string[] | Hostnames in `http(s)://` URLs in Bash commands. **Bare lowercase hostname only** — no scheme, port, or path. Exact, case-insensitive | 20 × 128 chars | 2.1.152+ |
| `filesRead` | string[] | Globs vs paths of files read this session. Forward-slash normalized, case-insensitive | 10 × 256 chars | 2.1.153+ |
| `manifestDeps` | object[] | `{file, pattern}` — **both JavaScript `RegExp` source strings**, max 256 chars. `file` matched against the manifest path (typically absolute), **case-insensitive**; `pattern` against contents, **case-sensitive**. Manifests > 512 KB skipped. **Not separator-normalized** — Windows paths use backslashes | 10 entries | 2.1.152+ |

The `cli` compound-command rule is a genuine footgun: a marketplace author declaring
`cli: ["terraform"]` gets no match from `cd infra && terraform plan`. Worth surfacing in
any validator ccstack offers marketplace authors.

`filesRead` and `manifestDeps` test the session's recorded file state, which **also
includes files Claude wrote or edited, and auto-loaded `CLAUDE.md` memory files**.

Only `cwd` can match at session start; the rest need session history, so they can only
surface via the spinner tip and the Discover tab.

Examples:

```json
{
  "name": "terraform-helpers",
  "source": "./plugins/terraform-helpers",
  "relevance": {
    "topic": "Terraform",
    "signals": { "cli": ["terraform"], "filesRead": ["**/*.tf"] }
  }
}
```

```json
{
  "name": "stripe-helpers",
  "source": "./plugins/stripe-helpers",
  "relevance": {
    "topic": "Stripe",
    "signals": {
      "manifestDeps": [
        { "file": "[/\\\\]package\\.json$", "pattern": "\"stripe\"\\s*:" }
      ]
    }
  }
}
```

The `file` regex must be **end-anchored** — a start-anchored pattern never matches an
absolute path.

Unknown fields under `relevance` and `relevance.signals` are **ignored at load time** so
older clients keep loading the marketplace. `claude plugin validate` surfaces them as
warnings, flags a non-object `relevance`, and rejects a `hosts` entry with a scheme,
port, or path.

### 6.3 The managed-settings allowlist gate

> **No marketplace's `relevance` declarations produce suggestions until an administrator
> adds it to the allowlist — including the official Anthropic marketplace.**

The key is **`pluginSuggestionMarketplaces`** (confirmed in the binary, 3 occurrences),
set in **managed settings**:

```json
{
  "extraKnownMarketplaces": {
    "acme-corp-plugins": {
      "source": { "source": "github", "repo": "acme-corp/claude-plugins" }
    }
  },
  "pluginSuggestionMarketplaces": ["acme-corp-plugins"]
}
```

Anti-spoofing rule: for any marketplace other than the official one, the **source must
be declared in the same managed settings** — as an `extraKnownMarketplaces` entry or in
`strictKnownMarketplaces`. *"The allowlisted name is ignored if the marketplace
registered on the machine came from a different source."* This stops an unrelated source
registering under an allowlisted name to get its plugins suggested org-wide.

The official marketplace is exempt from the source-declaration requirement, since its
name can only register from the official Anthropic source:

```json
{ "pluginSuggestionMarketplaces": ["claude-plugins-official"] }
```

### 6.4 `spinnerTipsEnabled` interaction

```js
spinnerTipsEnabled: S.boolean().optional().describe("Whether to show tips in the spinner")
```

The suggestion feature has **three surfaces with two different kill switches**:

| Surface | Version | Disabled by `spinnerTipsEnabled: false`? |
|---|---|:--:|
| **Spinner tip** — *"Working with Terraform? Install the terraform-helpers plugin"* | 2.1.152+ | **YES** |
| **Session-start notification** — `plugin suggestion: <name>@<mkt> · /plugin` (requires a `cwd` match) | 2.1.153+ | **YES** |
| **`/plugin` Discover tab pin** — pinned above results, annotated *"suggested for this directory"* | 2.1.154+ | **NO — independent of tip settings** |

Also disabling the first two: a custom `spinnerTipsOverride` configured with
`excludeDefault` (both confirmed in the binary; `settings.md` §2.4 already documents
`spinnerTipsOverride`'s replace semantics).

One **built-in** suggestion exists that is independent of the allowlist — but it is
still killed by `spinnerTipsEnabled: false`.

Frequency caps: a given plugin's suggestion appears **at most once every three sessions**
across spinner tip and session-start combined; neither repeats once installed; the
session-start notification additionally stops after being shown twice. The Discover pin
shows once, then the plugin lists in normal order.

**Claude Code never installs a plugin automatically. The user always confirms.**

Privacy, worth quoting because ccstack will be asked: *"Signal matching happens locally
on the user's machine. The matching adds no network traffic and does not report which
signals matched, or their values, to Anthropic or to the marketplace operator."*

> **ccstack relevance guidance.** `spinnerTipsEnabled` is a user-scope key ccstack can
> legitimately write — but the UI must not present it as "turn off plugin suggestions",
> because the **Discover tab pin survives it**. Accurate copy: *"Hides suggestion tips
> in the spinner and at session start. Suggested plugins still appear pinned in
> `/plugin`."*
>
> `pluginSuggestionMarketplaces` is **managed-scope, read-only** — render as locked,
> like every other managed key.

---

## 7. Live corpus on this machine

| Fact | Value |
|---|---|
| `plugin.json` files inspected | 58 (per `plugins.md` §2.1) |
| Manifests declaring `dependencies` | **0** |
| Marketplace entries declaring `dependencies` | **0** |
| Marketplace entries declaring `relevance` | **0** |
| `pluginSuggestionMarketplaces` in any settings file | **absent** |
| `spinnerTipsEnabled` in the user's settings | **absent** → default (tips on) |
| `allowCrossMarketplaceDependenciesOn` in any local marketplace | **0** |

Verification:

```bash
grep -l '"dependencies"' ~/.claude/plugins/cache/*/*/*/.claude-plugin/plugin.json   # no results
grep -rl '"relevance"'   ~/.claude/plugins/marketplaces/                            # no results
```

**Honest statement: there is no example of either feature on this machine.** Every JSON
block in §2, §3, and §6 is from the official docs or reconstructed from the binary
schema, not observed locally. This matches `plugins.md` §2.1, which already records
`dependencies` among the fields no real manifest here uses.

Two consequences:

1. **The disable hazard (§4.2) is currently latent, not active.** With zero declared
   dependencies across 10 enabled plugins, no reverse edge exists today. ccstack's guard
   is protection against a future install, not a fix for present breakage.
2. **ccstack cannot golden-fixture these from the live corpus.** Fixtures must be
   synthesized. Given `merge-semantics-tests.md`'s method note — *assert the fixture,
   not just the outcome* — synthesized dependency fixtures need the same discipline.

---

## 8. Doc vs reality

| # | Claim | Source | Reality | Impact |
|---|---|---|---|---|
| 1 | The string dependency form is *"a bare string with only the plugin name"* | `/en/plugin-dependencies` field table | The binary regex **accepts `name@marketplace`** in the string form, and normalizes both forms to the same string | Medium. A ccstack parser rejecting the qualified string form would reject valid manifests |
| 2 | Cross-marketplace deps go through the object form's `marketplace` field | docs' framing | Also expressible as `"name@marketplace"` (per 1). Both normalize identically | Low |
| 3 | *(unstated)* | — | A trailing `@^<range>` in the string form is **silently stripped** — an npm-style spelling yields an unversioned dependency with no error | Medium. Silent constraint loss; worth a lint |
| 4 | Disabling a depended-upon plugin is refused | `/en/plugin-dependencies` | True **only via the CLI**. Direct `enabledPlugins` editing has **no guard** — and that is ccstack's documented write path (`plugins.md` §7.6) | **High.** The core finding — §4.2 |
| 5 | Enabling writes `true` for dependencies | docs + `plugins.md` §7.3 | Confirmed, and **permanent**: the explicit `true` survives removal of the plugin that caused it | **High.** Silent deferral→override conversion — §4.1 |
| 6 | `spinnerTipsEnabled: false` disables plugin suggestions | reasonable reading of `/en/plugin-relevance` | Disables the spinner tip and session-start notice; the **Discover-tab pin is independent** | Medium. Mislabeled toggle — §6.4 |
| 7 | Version constraints control which version is fetched | `/en/plugin-dependencies` main flow | **Not for npm marketplace sources** — tag resolution is git-only. The constraint is checked at load and disables the plugin on mismatch | Medium |

Items 4 and 5 are the ones that change the build. Neither is a doc error — both are
consequences of combining correctly-documented facts with ccstack's chosen write path.

---

## 9. ccstack guidance

### 9.1 Read

| Source | Read? | Notes |
|---|:--:|---|
| `dependencies` in every installed `plugin.json` | **yes** | Forward graph. Normalize both forms to `name@marketplace` |
| `dependencies` in every marketplace entry | **yes** | Same graph. Precedence vs `plugin.json` is **unverified** (§10) |
| `allowCrossMarketplaceDependenciesOn` in each `marketplace.json` | **yes** | Security-relevant. Render with trust weight |
| `relevance` in marketplace entries | **yes** | Display-only |
| `pluginSuggestionMarketplaces` | **yes** | Managed scope — render **locked** |
| `spinnerTipsEnabled`, `spinnerTipsOverride` | **yes** | User-writable |
| `claude plugin list --json` → `errors` field | **yes** | Genuine oracle for *current* dependency health (§5) |
| `claude plugin prune --dry-run` | **yes** | Safe read-only oracle for orphans. **Never pass `-y`** |

### 9.2 Write

| Target | Write? | Guardrails |
|---|:--:|---|
| `enabledPlugins` (enable) | **yes** | Must **pre-compute and display the transitive enable set** (§4.3 check 3). Warn that dependency `true` writes are permanent |
| `enabledPlugins` (disable) | **yes, guarded** | **Must run the reverse-dependency check (§4.3 check 1) and block or confirm.** Non-negotiable — ccstack's write path bypasses the CLI's guard |
| `spinnerTipsEnabled` | **yes** | Label accurately (§6.4) — Discover pin survives |
| `dependencies` in a `plugin.json` | **only for plugins in ccstack's own truth repo** | Editing a cached marketplace plugin's manifest is pointless — the cache is replaced on update |
| `allowCrossMarketplaceDependenciesOn` | **NO** | Marketplace author's trust delegation, not the user's |
| `pluginSuggestionMarketplaces` | **NO** | Managed scope, read-only |
| `relevance` blocks | **NO** (v1) | Marketplace-author surface. Only if ccstack ever hosts a marketplace |

### 9.3 The disable dialog

The concrete UI this research demands. When a user toggles a plugin **off**:

```
Disable secrets-vault@acme-tools?

  ⚠ deploy-kit@acme-tools depends on it.

  Disabling secrets-vault alone will leave deploy-kit installed but
  broken — it will be disabled with a "dependency unsatisfied" error
  at the next session start.

  [ Disable both, in order ]   [ Disable anyway ]   [ Cancel ]

  Writes to ~/.claude/settings.json:
    - "deploy-kit@acme-tools":    true → false
    - "secrets-vault@acme-tools": true → false
```

Three properties that matter:

1. **The consequence is stated in outcome terms**, not error codes.
2. **"Disable anyway" exists.** ccstack's contract is an honest dry-run, not a nanny —
   `plugins.md` §7.6 frames the CLI's implicit correctness as *the problem*. Show the
   consequence, then let the user decide.
3. **The exact file diff is shown before writing**, per the dry-run contract.

And on **enable**, the mirror image — because it is the direction that writes extra keys:

```
Enable deploy-kit@acme-tools?

  This will also enable, permanently, at user scope:
    · secrets-vault@acme-tools   (currently: inherit → will become true)
    · audit-logger@acme-tools    (defaultEnabled: false → will become true)

  These stay enabled even if you later remove deploy-kit.
```

That last line is the one users will thank ccstack for. It is true, documented, and
invisible everywhere else.

---

## 10. Unverified — stated honestly

| Claim | Status | Why not verified |
|---|---|---|
| **Direct `enabledPlugins` editing bypasses the disable guard** | **High confidence, not behaviorally probed** | Deduced from three documented facts: the refusal is CLI behavior; settings files have no validator (no CLI oracle exists — `merge-semantics-tests.md` §8.6); `dependency-unsatisfied` explicitly covers *"installed but disabled"*. **Probing it needs a sandbox marketplace with two dependent plugins** — buildable with the §9 lab method, and worth doing before the plugin screen ships, since it is the premise of the guard |
| `plugin.json` vs marketplace-entry `dependencies` precedence | **Unverified** | Not documented either way. `plugins.md` §2.2 proves the entry wins for `name`; whether that generalizes to `dependencies`, or whether they union, is unknown. **ccstack should compute the union and flag any disagreement**, rather than guessing a winner |
| The `@^<range>` strip is intentional npm-tolerance | **Medium** | The regex transform is unambiguous; its *intent* is inferred |
| Whether the permanent `true` write happens at **project** scope when `--scope` is used | **Documented as "the target scope"** | Not probed |
| Any `relevance` runtime behavior | **Documented only** | Zero `relevance` blocks on this machine; testing needs a marketplace **and** managed settings, and writing managed settings was out of bounds |
| Frequency-cap state storage (where "once every three sessions" is tracked) | **Unknown** | Not located. Presumably `~/.claude.json`, which ccstack must not write regardless |
| `range-conflict` "too complex to intersect" threshold | **Unknown** | Documented qualitatively only |

The first row is the one to close. Everything else is either low-stakes or blocked by
constraints that will not lift.

---

## 11. Summary for the plan

- **The disable question is a graph question.** ccstack must build a reverse-dependency
  index; a per-plugin toggle cannot answer it.
- **ccstack's write path has no guard.** The CLI refuses to disable a depended-upon
  plugin; direct `enabledPlugins` editing does not. ccstack chose direct editing for good
  reasons and must therefore implement the guard itself. **This is the single most
  actionable finding here.**
- **Enable silently writes permanent `true` values** for dependencies, overriding
  `defaultEnabled: false`, and those survive removal of the plugin that caused them.
  Connects directly to `plugins.md` §7.3's tri-state semantics — dependency resolution is
  a machine writer that converts deferral into override.
- **"Unresolved dependency" is a stable state, not a crash** — a plugin can sit installed
  and inert because a marketplace was never added. First-class UI state.
- **`claude plugin list --json` and `claude plugin prune --dry-run` are real oracles** —
  rare in this corpus. Use both, read-only.
- **`relevance` is managed-gated and mostly display-only** for ccstack; the one writable
  key, `spinnerTipsEnabled`, does **not** disable the Discover-tab pin and must not be
  labeled as though it does.
- **Nothing on this machine uses either feature**, so the hazard is latent and fixtures
  must be synthesized.

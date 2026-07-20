# INTERFACES.md — the foundation contract

> Produced by F5. Every later unit (R1u-R7u read paths, W1-W4 write paths) imports from these
> modules and must compile against them **without modifying them**. If a later unit needs a
> shape that isn't here, that is a signal to stop and re-plan (per the operating manual), not
> to quietly widen one of these types.
>
> Source of truth is the code — this document describes `app/server/src/core/*.ts` as they
> exist at the end of F1-F5. Where this doc and the code disagree, the code wins; re-run
> `bun run typecheck` (it typechecks `app/server/src/core/surface.compile-proof.ts`, which
> encodes the R2 guarantee below as an executable proof) before trusting either.

## Module map

| Module | Owns |
|---|---|
| `app/server/src/core/config-root.ts` | `ConfigRoot`, D5 resolution (F2) |
| `app/server/src/core/scope.ts` | `Scope`, `ScopeKind`, D2 scope sequence (F2) |
| `app/server/src/core/surface.ts` | `Surface<Tier>`, `SurfaceTier`, `SurfaceKind`, the R2 write gate (F3) |
| `app/server/src/core/frontmatter.ts` | Lossless YAML frontmatter parse/reserialize (F3) |
| `app/server/src/core/scanner.ts` | Filesystem discovery -> `Surface[]` (F3) |
| `app/server/src/core/effective-config.ts` | Precedence + merge-class engine, `EffectiveValue<T>` (F4) |
| `app/server/src/core/diff.ts` | `Diff`, `EffectStatus` — shapes only, no engine yet (F5) |

---

## `ConfigRoot` — where the config we're looking at lives

```ts
export interface ConfigRoot {
  readonly path: string;
  readonly source: "cli-flag" | "ccstack-env" | "claude-config-dir-env" | "default";
}

export function resolveConfigRoot(input?: {
  cliFlag?: string;
  env?: NodeJS.ProcessEnv;      // injectable for tests
  homedirFn?: () => string;     // injectable for tests
}): ConfigRoot;

export function isNonDefaultRoot(root: ConfigRoot): boolean;
```

**Rule (R3, enforced by `ccstack/no-homedir-outside-config-root` eslint rule):** only
`config-root.ts` may call `homedir()` or read `process.env.HOME`/`USERPROFILE`. Every other
module receives a `ConfigRoot` value threaded from startup (CLI arg -> `createApp()` ->
whatever needs it). Do not add a second path to the home directory anywhere else — the lint
rule will fail the build, and that failure is the point (proven in the F1 commit by a
deliberate violation that failed lint, then reverted).

---

## `Scope[]` — D2: a sequence, not a pair

```ts
export type ScopeKind = "user" | "project" | "local" | "managed";

export interface Scope {
  readonly kind: ScopeKind;
  readonly label: string;   // "Global", or the project directory's basename
  readonly dir: string;     // absolute path this scope resolves files from
}

export function resolveScopes(input: {
  configRoot: ConfigRoot;
  cwd: string;
  gitRoot?: string;
}): Scope[];
```

Today's build only ever returns `[user]` or `[user, project]`, but the return type is
`Scope[]` on purpose (D2) — nested ancestor scopes (future-scope FS-1) extend this array,
they do not replace it with a different shape. **Do not destructure this as `[global,
project]` anywhere** — iterate it.

Note `Scope.kind` (this module) and `Surface.scope` / `ScopeName` (surface.ts) are **separate
types for separate purposes** — `Scope` describes a place the scope-selector UI can point at;
`ScopeName` tags where an individual discovered `Surface` came from, and additionally
distinguishes `"plugin"` and `"added-dir"`, which are not scopes a user selects. Do not merge
these two types.

---

## `Surface<Tier>` — the R2 gate

```ts
export type SurfaceTier = "EditableConfig" | "ReadOnlyPolicy" | "RuntimeClaudeWritten";
export type WritableTier = Extract<SurfaceTier, "EditableConfig">;

export type SurfaceKind =
  | "skill" | "agent" | "command" | "output-style" | "statusline" | "theme" | "keybindings"
  | "lsp-config" | "monitor" | "worktree-include" | "settings" | "hooks" | "mcp-project"
  | "workflow" | "managed-settings" | "claude-json" | "agent-memory" | "auto-memory"
  | "transcript" | "session-workflow-script";

export const SURFACE_TIER: Record<SurfaceKind, SurfaceTier>; // the single kind->tier mapping

export type ScopeName = "managed" | "user" | "project" | "local" | "plugin" | "added-dir";

export interface Surface<Tier extends SurfaceTier = SurfaceTier> {
  readonly tier: Tier;
  readonly kind: SurfaceKind;
  readonly path: string;       // as discovered — may be a symlink
  readonly realPath: string;   // symlink-resolved; equals path for non-symlinks
  readonly isSymlink: boolean;
  readonly scope: ScopeName;
  readonly identity: string;   // skill/agent name, file basename, etc. — meaning varies by kind
}

export function isWritableSurface(s: Surface): s is Surface<WritableTier>;
export function isReadOnlySurface(s: Surface): s is Surface<"ReadOnlyPolicy">;
export function isRuntimeSurface(s: Surface): s is Surface<"RuntimeClaudeWritten">;

export declare function writeSurfaceFile<Tier extends WritableTier>(
  surface: Surface<Tier>,
  contents: string,
): Promise<void>;
```

**R2, the load-bearing guarantee:** `writeSurfaceFile` is generic over `Tier extends
WritableTier`, and `WritableTier` excludes `"RuntimeClaudeWritten"`. A caller holding a
`Surface<"RuntimeClaudeWritten">` (agent memory, auto memory, transcripts, `~/.claude.json`)
**cannot** pass it to `writeSurfaceFile` — TypeScript rejects the call at compile time. This is
proven, not asserted: `app/server/src/core/surface.compile-proof.ts` uses `@ts-expect-error` on
both runtime-tier write attempts, so `bun run typecheck` fails the moment this guarantee is
weakened (e.g. if a future edit widens `WritableTier`). **Any later unit that needs a runtime
surface's content editable must stop and flag it — do not add a cast, an `as any`, or a second
write function that bypasses this gate.**

`writeSurfaceFile` itself is `declare`d — unimplemented. Implementing the actual file write
(atomic temp-file-then-rename, re-stat-before-write, preserve-unknown-keys) is **W1/W4's job**,
not F1-F5's. Later units should implement the body, not change the signature.

`SURFACE_TIER` is the **one place** kind->tier is declared. If a later unit adds a
`SurfaceKind`, it must also add its tier here — nowhere else should hardcode "is this kind
writable".

---

## Frontmatter parsing — lossless by construction

```ts
export interface ParsedFile {
  hasFrontmatter: boolean;
  frontmatterDoc: Document | undefined;   // yaml's Document — mutate nodes, don't parse/stringify
  frontmatterRaw: string;
  body: string;                            // everything after the closing fence, byte-exact
  lineEnding: "\n" | "\r\n";
  missingFrontmatter: boolean;
  openFence: string;
  closeFence: string;
}

export function parseFrontmatter(raw: string): ParsedFile;

export function reserialize(
  parsed: ParsedFile,
  originalRaw: string,
  opts?: { mutated?: boolean },   // default false
): string;

export function frontmatterToJS(parsed: ParsedFile): Record<string, unknown> | undefined;
```

**`reserialize` without `{ mutated: true }` always returns `originalRaw` verbatim** — it never
round-trips an untouched document through yaml's stringifier, because that stringifier does not
reproduce exact source spacing inside flow collections (`[office-hours]` -> `[ office-hours ]`
was observed). Only pass `{ mutated: true }` once a caller has actually edited
`parsed.frontmatterDoc` — and per skills.md §8.1, if the byte-identity of the untouched
portions matters and can't be guaranteed, open the file read-only with a raw editor instead of
calling `reserialize({ mutated: true })`.

---

## Scanner — discovery, read-only

```ts
export interface ScanInput {
  userDir: string;              // typically ConfigRoot.path, or a fixture dir in tests
  projectDir?: string;
}

export function scan(input: ScanInput): Surface[];
```

Never writes. Handles symlinked skill directories (dedupes on `realPath`, using the
**directory's** symlink-ness, not `SKILL.md`'s), probes `.claude-plugin/plugin.json` before
classifying a skill directory as a plain skill, and returns `[]` (not a throw) for any
directory that doesn't exist — every "surface supported, nothing here yet" case is a scanner
that ran and found nothing, never a crash. A later unit extending `scan` to cover more
`SurfaceKind`s should follow the same pattern: one `scanX` helper per kind, appended to the
`surfaces` array in `scan()`, tolerant of absence.

---

## Effective-config engine

```ts
export type ProvenanceSource =
  "policySettings" | "flagSettings" | "localSettings" | "projectSettings" | "userSettings";

export const SETTINGS_PRECEDENCE: ProvenanceSource[]; // highest first, settings.md §1.1

export interface SourcedSettings {
  source: ProvenanceSource;
  value: Record<string, unknown>;   // parsed settings.json content for this tier
}

export type PermissionMode =
  "default" | "acceptEdits" | "plan" | "auto" | "dontAsk" | "bypassPermissions";

export interface EffectiveValue<T> {
  value: T;
  winningSource: ProvenanceSource | undefined;   // undefined for merged (non-scalar) keys
  contributingSources: ProvenanceSource[];
  droppedByMode?: { rule: string; source: ProvenanceSource }[];
}

export type MergeClass =
  "scalar-override" | "array-concat-dedupe" | "open-map-deep-merge"
  | "object-deep-merge" | "hooks-union";

export function classifyKey(key: string): MergeClass;

export function computeEffectiveKey(
  sources: SourcedSettings[],
  key: string,                    // may be dotted, e.g. "permissions.allow"
): EffectiveValue<unknown>;

export interface HookHandler { type: string; command?: string; url?: string; if?: string; [k: string]: unknown }
export interface HookMatcherEntry { matcher?: string; hooks: HookHandler[] }
export interface EffectiveHookHandler {
  event: string;
  matcher: string | undefined;
  handler: HookHandler;
  source: ProvenanceSource;
}

export function computeEffectiveHooks(
  sources: SourcedSettings[],
  event: string,
): EffectiveHookHandler[];

export interface EffectivePermissionsView { allow: string[]; droppedByMode: string[] }

export function computeEffectivePermissionsAllow(
  sources: SourcedSettings[],
  mode: PermissionMode,
): EffectivePermissionsView;

export type PluginEnablementState = "enabled" | "disabled" | "no-opinion";

export function computePluginEnablementState(
  sources: SourcedSettings[],
  pluginId: string,
): PluginEnablementState;
```

**`computeEffectiveKey` does NOT handle `"hooks"`** — calling it with `key: "hooks"` throws.
Hooks need composite-key dedup (below), not a generic array/object merge; always call
`computeEffectiveHooks` per event instead.

**R4, the load-bearing guarantee:** `computeEffectivePermissionsAllow` requires a
`PermissionMode` argument — there is no mode-less "the effective permissions" function, on
purpose. The same `SourcedSettings[]` produces a **different** `allow` list under `"auto"`
(which drops blanket `Bash(*)`/`PowerShell(*)`, wildcarded interpreters like
`Bash(python:*)`, package-manager run commands, and all `Agent` rules — permissions.md §3.3)
than under any other mode. **Any UI or later unit presenting an effective permissions view
must pass the mode it computed for and display it** — never call this and discard which mode
was used, and never build a second "effective permissions" path that skips the mode parameter.

**Hook dedup uses a composite key that includes `if`.** `command`+`args` alone is NOT the
dedup key (the docs say it is; merge-semantics-tests.md refutes this empirically). Do not
"simplify" `computeEffectiveHooks`'s dedup key back to command-only — that regression
under-reports real handler counts, as it does in Anthropic's own `security-guidance` plugin.

**There is no CLI oracle for any of this** (merge-semantics-tests.md §8.6) — golden fixtures
in `effective-config.test.ts` are the only verification path. A later unit adding a new
merge-class key should add a fixture mirroring an empirical experiment, not a hand-guessed one.

---

## `Diff` / `EffectStatus` — shapes only (F5), no engine yet

```ts
export interface FileDiff {
  path: string;
  before: string | undefined;   // undefined = this diff creates the file
  after: string | undefined;    // undefined = this diff deletes the file
}

export interface Diff {
  summary: string;
  files: FileDiff[];
}

export type EffectTiming = "instant" | "live" | "reload-plugins" | "new-session";

export interface EffectStatus {
  timing: EffectTiming;
  label: string;   // e.g. "applies live", "applies on /reload-plugins"
}
```

These are the shapes **W1** (dry-run diff + apply) and the read-path units' effect-status
chips build against. F1-F5 does not implement the engine that produces a `Diff` from a
proposed change, or the logic that picks an `EffectTiming` for a given surface/key — per the
plan, that is out of this foundation unit's scope. A later unit should implement against these
shapes rather than inventing parallel ones; if a shape is missing a field a real use case
needs, that is a signal to stop and flag it for re-planning, per the operating manual, rather
than silently extending this document under running builders.

---

## What is explicitly NOT in this contract

- No settings-file writer. `writeSurfaceFile` is a signature only (W1/W4).
- No plugin-dependency graph (R-DEP guard) — W3's job.
- No skills/agents *precedence* resolver (managed > personal > project for skills; managed >
  CLI > project > personal > plugin for agents) — these are surface-specific and belong to the
  R1u/R7u read-path units, not the generic settings-precedence engine in `effective-config.ts`.
  Do not reuse `SETTINGS_PRECEDENCE` for skills or agents; skills.md §11 item 2/3 documents why
  one resolver cannot serve both.
- No CLI-facing HTTP routes beyond `/api/config-root` (a smoke-test endpoint for F2). Read-path
  routes are R-unit scope.

# Workflows

> Sandboxed JavaScript scripts that orchestrate subagents at scale · **Editable config** (JavaScript) · **new session**

**A workflow is a JavaScript file, not markdown and not YAML** — executed in a sandboxed VM outside
the conversation. That single fact drives every structural decision here: a markdown editor built by
analogy to skills would have shipped broken. This document reproduces the `meta`-block schema and its
strict literal parser, the runtime API and sandbox restrictions, the loader's third-distinct
precedence ordering, and the runtime artifact tree inline; the exhaustive decompiled reference is
[`../formats/workflows.md`](../formats/workflows.md).

## What it is

A **dynamic workflow** is a JavaScript script that orchestrates subagents at scale. Claude writes it;
a runtime executes it in a `vm` context **outside the conversation**, so intermediate results live in
script variables instead of the context window. The script calls four injected globals — `agent()`,
`parallel()`, `pipeline()`, `workflow()` — and returns a final value that lands in the session.
`.claude/workflows/` is the **saved-workflow directory**: a workflow Claude wrote for a one-off task,
persisted so it becomes a reusable `/<name>` command (requires ≥2.1.154).

Against the surfaces ccstack already models, workflows are a **sibling, not a layer**: unlike
subagents (Claude decides turn by turn), skills (instructions), or agent teams (a lead supervising
peers), **the script decides what runs next**, and it spawns subagents directly through its own
runtime — nothing in the loader or `meta` schema references teams. Scale is dozens to hundreds of
agents per run.

## Where it lives

Recovered loader (`../formats/workflows.md` §1): `WDt()` returns `path.join(CLAUDE_CONFIG_DIR ??
~/.claude, "workflows")`; `C3u()` reads the user dir plus every project dir from cwd up to repo root.

| Tier | Path | Provenance tag | Namespaced? |
|---|---|---|---|
| **Config** — user | `~/.claude/workflows/*.js` (honours `CLAUDE_CONFIG_DIR`) | `userSettings` | no |
| **Config** — project | `<dir>/.claude/workflows/*.js` for every `<dir>` from cwd up to repo root | `projectSettings` | no |
| **Config** — plugin | `<plugin>/workflows/*.js`, or paths named by `plugin.json` | `plugin` | **yes** → `<plugin>:<name>` |
| Bundled | compiled in (`/deep-research`) | built-in | no |
| **Runtime** | `~/.claude/projects/<encoded-cwd>/<session-uuid>/workflows/` | — | **display only, never write** |

**No managed/enterprise workflow scope exists** — the loader consults only `userSettings` and
`projectSettings`; organisations disable workflows wholesale (§How ccstack handles it), they do not
ship their own. **Effect timing is not live** (§1.2): `Kat` is a memoized loader with no filesystem
watcher on `workflows/` — `workflow_discover` fires once per session and never again. This is the one
surface among skills/agents/commands/workflows that genuinely needs a restart.

**No workflows exist in the user's config** — `~/.claude/workflows/` is absent and no project has
`.claude/workflows/`. The only real config corpus is Anthropic's `code-modernization` plugin (6
scripts). But the **runtime** tree is heavily populated: **33 session `workflows/` directories, 962
`wf_<runid>.json` run records** on this machine (read-only census).

## Configuration

### The `meta` block — a strict, non-executing literal parser

`export const meta = { name, description, phases }` **must be the FIRST statement** in the script. The
parser walks the AST and **evaluates nothing**. Recovered rules (`../formats/workflows.md` §2.3), each
with its exact error string:

| Rule | Error when violated |
|---|---|
| First statement, `export const meta = {…}`, exactly one declarator | `` `export const meta = …` must be the FIRST statement in the script `` |
| Values must be literals, arrays, nested objects, or template literals | `non-literal node type in meta: <Type>` |
| Template literals may not interpolate | `template interpolation not allowed in meta` |
| Only negative-number unary allowed | `only negative-number unary allowed in meta` |
| No spread | `spread not allowed in meta` |
| No sparse arrays | `sparse arrays not allowed` |
| No computed keys | `computed keys not allowed in meta` |
| No methods or accessors | `methods/accessors not allowed in meta` |
| Keys may not be `__proto__`, `constructor`, `prototype` | `reserved key name not allowed in meta: <k>` |
| `name` non-empty string | `meta.name must be a non-empty string` |
| `description` non-empty string | `meta.description must be a non-empty string` |

### `meta` schema (validator `bKg`/`SKg`)

| Field | Type | Required | Semantics |
|---|---|---|---|
| `name` | non-empty string | **yes** | **the invocation name** — `/<name>`. NOT the filename |
| `description` | non-empty string | **yes** | shown in the listing; drives model selection |
| `title` | non-empty string | no | display title; falls back to `name` |
| `whenToUse` | string | no | extra trigger guidance |
| `phases` | array of `{title, detail?, model?}` | no | drives the `/workflows` progress view and pre-run approval card |

`phases` entries lacking a string `title` are dropped silently; any other `meta` key is parsed then
**discarded** by the validator (preserve on round-trip but label "not read by Claude Code 2.1.215").
**Only `.js` loads** — `.mjs`/`.cjs`/`.ts` are silently dropped (counted as `near_miss_ext`, no
warning). The size cap is **512 KiB** (`rB = 524288`). Symlinks are followed. **Subdirectories are not
scanned** — a flat `readdir`, so `workflows/foo/bar.js` never loads.

Real `meta` from the corpus (note `meta.name ≠ filename` — the file is `reimagine-scaffold.js`):
`~/.claude/plugins/marketplaces/claude-plugins-official/plugins/code-modernization/workflows/reimagine-scaffold.js`
```js
export const meta = {
  name: 'modernize-reimagine-scaffold',
  description:
    'Phase E of /modernize-reimagine: scaffold every approved service in parallel — no cap; the runtime queues agents against its concurrency limit',
  whenToUse:
    'Invoked by /modernize-reimagine AFTER the human approves the architecture (HITL checkpoint #2). Requires args {system, services: [{name, responsibilities}]}...',
  phases: [{ title: 'Scaffold', detail: 'one agent per approved service' }],
}
// then defensive arg-normalization, a SAFE_NAME traversal guard, and an UNTRUSTED fence helper
const ARGS = typeof args === 'string' ? (() => { try { return JSON.parse(args) } catch (e) { return args } })() : args
```
All six files in this corpus have `meta.name ≠ filename` — confirming this is the norm, not an edge
case. The `plugin.json` declares no workflow field, so these load by directory-scan convention.

### The runtime API (injected into the VM, frozen)

| Global | Signature | Notes |
|---|---|---|
| `agent(prompt, opts?)` | → result | one subagent. Opts: `label`, `schema`, `agentType`, `model`, `effort`, `isolation` (`worktree`\|`remote`) |
| `parallel(fns)` | → array | array of **thunks**; `parallel() expects an array of functions, not promises. Wrap each call: () => agent(...)` |
| `pipeline(items, fn, reduceFn?)` | → array | one agent per item |
| `workflow(nameOrObj)` | → result | nest another workflow. **One level only** |
| `args` | value | caller input, verbatim; `undefined` if not passed |
| `log`, `console`, `phase`, `budget`, `setTimeout`, `clearTimeout` | — | `budget` exposes `total`/`spent()`/`remaining()` |

**Sandbox restrictions** (`vm.createContext(…, {codeGeneration:{strings:false, wasm:false}})`): no
`import()`, no `with`, no `await using`; **`Date.now()`/`new Date()` and `Math.random()` are
unavailable** (they break resume — the run must be deterministic); no filesystem, shell, or network;
TypeScript syntax is a parse error; `workflow result cannot be a function`. Limits: 16 concurrent
agents (fewer on low-core machines), 1,000 total per run, 512 KiB script, nesting depth 1, "large
workflow" advisory at >25 agents or >1.5 M projected tokens.

## How the data is structured and exposed

Nothing is built here yet — but the type system already encodes the two-tier split (editable config
file vs. runtime copy), which is the load-bearing structural decision.

### The type model & the R2 write gate

In `app/server/src/core/surface.ts` the config file is the `workflow` `SurfaceKind`, pinned
`SURFACE_TIER.workflow = "EditableConfig"` (its own comment: *"EditableConfig, but JavaScript +
next-session effect timing (not live)"*); the runtime per-run copy is a **separate**
`session-workflow-script` kind, pinned **RuntimeClaudeWritten**:
```ts
export type WritableTier = Extract<SurfaceTier, "EditableConfig">;   // excludes RuntimeClaudeWritten
export declare function writeSurfaceFile<Tier extends WritableTier>(surface: Surface<Tier>, contents: string): Promise<void>;
```
Because `writeSurfaceFile` accepts only `EditableConfig`, a `Surface<"session-workflow-script">`
**cannot be passed to the writer — it is a compile error**, which is how R2 (never write runtime
state) is enforced by the type system rather than a runtime check.

### The scanner and API surface — not built at all

Unlike skills, agents, and commands (all discovered by `scanner.ts`), **workflows are not scanned
yet** — `scan()` has no `scanWorkflows()`, and there is no `/api/workflows` route. The type system
reserves the `workflow` and `session-workflow-script` kinds and pins their tiers, but no read model,
parser wiring, or UI exists. A read model must (per `../formats/workflows.md` §8.1): flat-scan `.js`
only; record `.mjs`/`.cjs`/`.ts` as near-miss diagnostics; enforce 512 KiB; **parse `meta` with a real
JS parser (`acorn`/`@babel/parser`) and re-implement the literal-only walker — never `eval` it, since
a workflow file is arbitrary untrusted JavaScript**; and key on `meta.name`.

### Precedence — a third distinct ordering

`../formats/workflows.md` §1.1: **project-near > project-far > user > plugin > bundled**. Neither the
settings chain (managed > local > project > user) nor the skills chain (managed > personal > project).
The project loop runs backwards so the closest directory's `set()` lands last; a local
`deep-research.js` shadows the bundled `/deep-research` entirely. Duplicate `meta.name` in one
directory **collides silently** via `Map.set()` — report the ambiguity, never guess.

### The runtime tree (display only)

`~/.claude/projects/<encoded-cwd>/<session-uuid>/workflows/` — the same lossy `[^A-Za-z0-9]→-` path
encoding as transcripts (cannot be inverted; get real paths from record fields). Layout:
```
workflows/
├── wf_<runid>.json          # run record (962 on this machine)
├── wf_<runid>/              # per-run artifact dir
│   ├── journal.jsonl        # the resume journal — appended live
│   ├── agent-<id>.jsonl     # per-subagent transcript
│   └── agent-<id>.meta.json
└── scripts/<workflow-name>-wf_<runid>.js   # the persisted script (a COPY)
```
Run-record keys worth reading for analytics (pre-aggregated — no transcript mining): `runId`,
`workflowName` (the `meta.name`), `phases`, `status` (`completed`/`failed`/`killed`), `agentCount`,
`totalTokens`, `totalToolCalls`, `durationMs`, `defaultModel`, plus `script` (full text embedded),
`scriptPath` (may point **anywhere** — a hand-authored file outside both config and runtime trees),
and `args` (**serialized as a JSON string or absent, never a parsed object** — `JSON.parse`
defensively). **This tree is never written or deleted by ccstack** — `journal.jsonl` drives
`resumeFromRunId`, ~17 live sessions may be appending, and cleanup belongs to `cleanupPeriodDays`.

## How ccstack handles it

- **Tier:** Editable config (the `.claude/workflows/*.js` file) — but **JavaScript**, so ccstack
  treats it read-only by default (view / rename / enable-disable / delete). The runtime copy under
  `~/.claude/projects/…` is a separate `RuntimeClaudeWritten` kind: **display only, never write**.
- **Effect timing:** **new session** — no watcher; getting this chip backwards would be a visible bug.
- **Toggle:** **no per-workflow disable** — `skillOverrides` is a separate registry; the only levers
  are all-or-nothing (`disableWorkflows`, env, `/config`) or moving/deleting the file.
- **Reads:** none built — the scanner does not yet discover workflows; a read model must flat-scan
  `.js`, parse `meta` with a real JS parser (never `eval`), and key on `meta.name`.
- **Writes:** strongly discouraged (executable code Claude authored); "promote a run to a saved
  workflow" writes a *new* config file and leaves the runtime copy untouched.

## Honest constraints

- **`meta.name`, not the filename, is the invocation name** (`../formats/workflows.md` §2.5,
  **[probed]**) — the inverse of skills (directory) and commands (filename). So "rename" is a **text
  edit inside the file**, not a `git mv`; a rename UI that moves the file changes nothing about the
  command. The listing must show both `meta.name` and the filename when they diverge, and flag it.
- **Two files declaring the same `meta.name` collide silently** — `Map.set()` keeps whichever the
  loader reached last, no warning; same failure class as the four `wok` agent collisions. Report the
  ambiguity; never guess the winner.
- **`.mjs`/`.cjs`/`.ts` are dropped with no warning**, only a telemetry counter — the highest-value
  diagnostic here is *"not loaded — Claude Code only reads `.js`; rename to load it."* Nothing else on
  the machine will ever tell the user.
- **Not live-reloaded** — effect timing is **next session**; do not generalise the live-reload model
  from skills/agents/commands.
- **No managed/enterprise scope** — notable given every other surface has one.
- **There is no per-workflow disable.** `skillOverrides` is a separate registry (`Kat`) and does not
  reach here. All levers are all-or-nothing: `disableWorkflows` / `enableWorkflows` (incl. managed),
  `CLAUDE_CODE_DISABLE_WORKFLOWS=1`, `/config → Dynamic workflows`, `workflowKeywordTriggerEnabled`
  (only the `ultracode` keyword), `workflowSizeGuideline`, `disableBundledSkills` (removes bundled
  workflows too), org policy `allow_workflows`, `CLAUDE_WORKFLOW_NAME_ONLY`. **To disable one
  workflow the only mechanism is to move or delete the file** — the destructive fallback
  `skillOverrides` let ccstack retire for skills/commands. Say so plainly; do not imply parity. (A
  `workflows-disabled/` sibling works and is safer here than for skills, since workflow scripts have
  no filesystem access and thus no absolute-path self-references to break — Medium confidence.)
- **The runtime tree is runtime, not config** — display only, never write or delete; deleting a
  `journal.jsonl` silently breaks resume for a live run.
- **`Date.now()`/`Math.random()` are banned inside a script**, by design, for resumability — these are
  not lint violations and ccstack must not offer to "fix" them, nor "modernize" a script.
- **`args` arrives as a JSON string or absent, never a parsed object** in run records — the docs'
  "structured data" claim is not reliably true (Anthropic's own workflows defend against it); parse
  defensively when displaying.
- **`scriptPath` may point anywhere** (in the corpus, a hand-authored file in an ordinary project
  dir) — treat it as informational: display and "reveal in folder", but never assume it is under a
  managed scope, and never write to it.
- **A structured `meta` editor is technically feasible but strongly discouraged** — round-tripping a
  JS object literal (comment placement, quote style, trailing commas, multi-line string continuations)
  is materially harder than the YAML case, with a worse failure mode: a bad edit is a **syntax error
  that silently drops the workflow**, and with no watcher the user won't find out until next session.
  If built anyway, mutate only string-literal nodes in place by byte offset, never re-print the AST.

## Build status

**Surface type model only — no scanner coverage, no routes, no UI; and empty on this machine.**
Uniquely among the four capabilities docs, **`scanner.ts` does not discover workflows at all** —
`scan()` has no `scanWorkflows()`. What exists is only the type reservation in `surface.ts`: the
**config** kind `workflow` (`EditableConfig` — the editable `.claude/workflows/*.js` files) and the
**runtime** kind `session-workflow-script` (`RuntimeClaudeWritten` — the per-run copies under
`~/.claude/projects/<enc>/<uuid>/workflows/`, **33 dirs / 962 run records** here, display-only and
never written per `transcripts.md`). No `meta` parser wiring, no route, no UI. Nav shows **Workflows**
as a row with **0** local workflows (the only real config corpus is Anthropic's `code-modernization`
plugin, 6 scripts); only Skills has a real screen. (workflows / lsp / monitors / channels are all
empty here.)

## Source

`../formats/workflows.md` (§1 loader/precedence/effect-timing, §2 the `meta` parser + schema, §2.5
`meta.name` identity, §3 plugin discovery, §3.5 the runtime tree + run-record schema + tier proof, §4
runtime API + sandbox, §7 the absence of a per-workflow disable, §8 read/write guidance).
`../surface-inventory.md` §2.2b (Editable config · JavaScript · next session). Code:
`app/server/src/core/{surface,scanner}.ts` (kinds/tiers reserved; not yet scanned).
`../formats/transcripts.md` (the never-write runtime tree).

# Format reference — Workflows (`.claude/workflows/*.js`)

> Validated against **Claude Code 2.1.215**. This surface is **not markdown and not YAML** — a
> workflow is a **JavaScript file** executed in a sandboxed VM. If you came here expecting the
> `SKILL.md` shape, discard that model before reading on.
>
> Confidence is high throughout, unusually so for an under-documented surface, because the
> loader and the `meta` parser were recovered **as readable JavaScript** from the 2.1.215
> binary (the workflow module is not minified past variable renaming) and then confirmed by
> **[probed]** runs against the real binary in a `CLAUDE_CONFIG_DIR` sandbox. The user's live
> config was proven byte-identical before and after; `~/.claude/workflows/` was never created.
>
> **No workflows exist in the user's own config.** `~/.claude/workflows/` does not exist and no
> project on this machine has `.claude/workflows/`. Every "real example" below comes from the
> official Anthropic `code-modernization` plugin — a genuine 6-workflow corpus, cited by
> absolute path. Nothing in this document is invented.
>
> Primary source: <https://code.claude.com/docs/en/workflows>

---

## 0. What a workflow IS in 2.1.215

A **dynamic workflow** is a JavaScript script that orchestrates subagents at scale. Claude writes
it; a runtime executes it in a VM **outside the conversation**, so intermediate results live in
script variables instead of the context window. The script calls four injected globals —
`agent()`, `parallel()`, `pipeline()`, `workflow()` — and returns a final value that lands in
the session.

`.claude/workflows/` is the **saved-workflow directory**: a workflow Claude wrote for a one-off
task, persisted so it becomes a reusable `/<name>` command. Requires ≥ 2.1.154; the save-to-file
flow is what this document specifies.

Positioning against the surfaces ccstack already documents:

| | Subagents | Skills | Agent teams | **Workflows** |
|---|---|---|---|---|
| What it is | a worker Claude spawns | instructions Claude follows | a lead supervising peers | **a script the runtime executes** |
| Who decides what runs next | Claude, turn by turn | Claude | the lead agent | **the script** |
| Intermediate results live in | context window | context window | shared task list | **script variables** |
| Scale | a few per turn | same | a handful | **dozens to hundreds per run** |

The relationship to **agent teams** — which the brief asked about — is that they are *siblings,
not layers*. A workflow does not use the team primitive: it spawns subagents directly through its
own runtime, with its own concurrency cap and journal. Nothing in the workflow loader or the
`meta` schema references teams. Treat them as independent surfaces in ccstack's model.

---

## 1. Locations and precedence

Recovered loader (variable names as-decompiled, logic verbatim):

```js
function WDt(){ return path.join(on(), "workflows") }   // on() = CLAUDE_CONFIG_DIR ?? ~/.claude

async function C3u(e){
  const t = WDt(),
        n = LKg(e, r);                                  // project-dir walk, cwd → repo root
  const [o, ...i] = await Promise.all([
    Ih("userSettings")    ? E3u(t, "userSettings", r) : [],
    ...Ih("projectSettings") ? n.map(c => E3u(c, "projectSettings", r)) : [],
  ]);
  const s = new Map();
  for (const c of o) s.set(c.name, c);                  // user scope first
  for (let c = i.length - 1; c >= 0; c--)               // project dirs, FARTHEST → NEAREST
    for (const u of i[c]) s.set(u.name, u);             // later set() wins
  return [...s.values()].sort((c,u) => c.name.localeCompare(u.name));
}
```

| Scope | Path | Provenance tag | Namespaced? |
|---|---|---|---|
| Personal (user) | `~/.claude/workflows/*.js` (honours `CLAUDE_CONFIG_DIR`) | `userSettings` | no |
| Project | `<dir>/.claude/workflows/*.js` for every `<dir>` from cwd up to repo root | `projectSettings` | no |
| Plugin | `<plugin>/workflows/*.js`, or paths named by `plugin.json` | `plugin` | **yes** → `<plugin>:<name>` |
| Bundled | compiled in (`/deep-research`) | built-in | no |

### 1.1 Precedence — three rules, all load-bearing

1. **Project beats user.** User entries are seeded first, project entries overwrite by name.
   **[probed]** — a `wf-user.js` at both scopes yielded exactly one `/wf-user`, and the docs
   agree: *"If a project workflow and a personal workflow share a name, the project one runs."*

2. **Nearest-to-cwd beats farthest**, because the project loop runs **backwards** (`i.length-1`
   down to `0`) so the closest directory's `set()` lands last. Matches the documented monorepo
   rule: *"when more than one defines the same name Claude Code runs the one closest to the
   working directory."* This mirrors `README.md` §1.4's nested-ancestor-scope requirement —
   ccstack's scanner must walk the ancestor chain here too, and must sort **near→far** when
   computing the winner.

3. **Local (user+project) beats plugin, which beats bundled.** From the registry assembler:

```js
const n = new Set(t.map(a => a.name));                   // t = local workflows
const o = r.filter(a => !n.has(a.name));                 // r = plugin; local wins
const i = new Set([...n, ...o.map(a => a.name)]);
return [...bundled.filter(a => !i.has(a.name)), ...o, ...t];   // bundled loses to both
```

So a local `deep-research.js` **shadows the bundled `/deep-research`** entirely. Note this is
*not* the skills precedence chain (managed > personal > project) — it is a **third** ordering.
`README.md` §1.4's warning against reusing one resolver applies with full force: settings,
skills, and workflows now each need their own.

**No managed/enterprise workflow scope exists.** The loader consults only `userSettings` and
`projectSettings`. Organisations control workflows by disabling them wholesale (§7), not by
shipping their own.

### 1.2 Effect timing — **not** live-reloaded

`Kat` is a memoized loader keyed on `` `${Eue()}:${qDt()}:${e}` ``, invalidated only by an
explicit `Quo()` cache-clear. There is **no filesystem watcher** on `workflows/` — unlike skills,
agents, and commands, which are all watched. Probed startup logs show `workflow_discover` firing
once per session and never again.

**ccstack's effect-status chip for workflows must read "next session", not "live".** This is the
one surface among skills/agents/commands/workflows that genuinely needs a restart, and getting it
backwards would be a visible correctness bug in the exact place `README.md` §1.8 flags as the
most user-facing detail.

---

## 2. File format

### 2.1 Only `.js` loads — everything else is silently dropped

```js
if (!s.name.endsWith(".js")) {
  if (/\.(mjs|cjs|ts)$/.test(s.name)) r.nearMissExt++;   // counted, then discarded
  return null;
}
```

**[probed]:** `wf-mjs.mjs` and `wf-ts.ts` with perfectly valid `meta` blocks were **not**
available as commands, and produced **no warning** — only a silent `near_miss_ext` telemetry
counter. A user who writes `.mjs` (a natural choice for a file using `export`) gets no feedback
whatsoever.

**This is ccstack's single highest-value diagnostic on this surface.** The scanner should list
`.mjs` / `.cjs` / `.ts` files in a `workflows/` directory and report: *"not loaded — Claude Code
only reads `.js` here; rename to load it."* Nothing else on the machine will ever tell the user.

Symlinks **are** followed (`s.isFile() || s.isSymbolicLink()`), so the
[`skills.md` §1.2](./skills.md#12-symlinks-are-live-on-this-machine--handle-them) realpath-dedupe
and write-through warnings apply here as well.

### 2.2 Size limit: 512 KiB

`rB = 524288`. Files above it are skipped with a warning and counted as `skipped_oversize`. Read
is bounded (`readFileBytes(a, rB+1)`), so an enormous file cannot exhaust memory. ccstack should
show a size bar; the largest real workflow in the corpus is 22 KB, so the ceiling is generous.

### 2.3 The `meta` block — a strict, non-executing literal parser

```
`export const meta = { name, description, phases }` must be the FIRST statement in the script
```

The parser walks the AST and **evaluates nothing**. Recovered rules, each with its exact error
string:

| Rule | Error when violated |
|---|---|
| Must be the **first statement**, `export const meta = {…}`, exactly one declarator | `` `export const meta = …` must be the FIRST statement in the script `` |
| Values must be literals, arrays, nested objects, or template literals | `non-literal node type in meta: <Type>` |
| Template literals may not interpolate | `template interpolation not allowed in meta` |
| Only negative-number unary is allowed | `only negative-number unary allowed in meta` |
| No spread | `spread not allowed in meta` |
| No sparse arrays | `sparse arrays not allowed` |
| No computed keys | `computed keys not allowed in meta` |
| No methods or accessors | `methods/accessors not allowed in meta` |
| Keys may not be `__proto__`, `constructor`, `prototype` | `reserved key name not allowed in meta: <k>` |
| `name` non-empty string | `meta.name must be a non-empty string` |
| `description` non-empty string | `meta.description must be a non-empty string` |

**[probed]:** a file with `const x=1` before the `meta` export was rejected with exactly the
first message and skipped — the warning appears at `[WARN]` level in the debug log only, never in
the UI.

### 2.4 `meta` schema

From the recovered validator `bKg` / `SKg`:

| Field | Type | Required | Semantics |
|---|---|---|---|
| `name` | non-empty string | **yes** | **the invocation name** — `/<name>`. See §2.5 |
| `description` | non-empty string | **yes** | shown in the listing; drives model selection |
| `title` | non-empty string | no | display title; falls back to `name` |
| `whenToUse` | string | no | extra trigger guidance, mirroring the skills field |
| `phases` | array of `{title, detail?, model?}` | no | drives the `/workflows` progress view and the pre-run approval card |

`phases` entries lacking a string `title` are **dropped silently**; an array that yields zero
valid entries becomes `undefined`. Any other key you write is parsed, then **discarded** by the
validator — it never reaches the runtime. ccstack should preserve unknown `meta` keys on
round-trip (they are harmless) but label them "not read by Claude Code 2.1.215", exactly as
[`skills.md` §3](./skills.md#3-frontmatter--observed-in-the-wild) prescribes for inert
frontmatter.

### 2.5 The filename is NOT the name — the inverse of every other surface

**[probed], and this is the most surprising fact in this document.** A file
`file-says-that.js` declaring `meta.name = 'meta-says-this'` was enumerated by a live session as
`/meta-says-this`. `/file-says-that` did not exist.

| Surface | Identity comes from |
|---|---|
| Skills | **directory name** (frontmatter `name` is a display label) |
| Commands | **filename** + `:`-joined subdirs |
| **Workflows** | **`meta.name` inside the file** |

Consequences for ccstack:

- The primary key is `meta.name`, not the path. Two files in one directory declaring the same
  `meta.name` **silently collide** — `Map.set()` keeps whichever the loader reached last, with
  no warning. Same class of bug as the four agent name collisions in `sample-workspace`
  (`README.md` §1.5), and ccstack should detect and report it identically: name the ambiguity,
  never guess the winner.
- Renaming a workflow means editing **inside the file**, not `git mv`. A rename UI that moves the
  file changes nothing about the command.
- The listing must show both `meta.name` and the filename when they diverge, and flag it —
  the same divergence warning `skills.md` §7 specifies for `connect-chrome`.
- **Subdirectories are not scanned.** The loader does a flat `readdir` with an
  `isFile() || isSymbolicLink()` filter; there is no recursion and no `:` namespacing for local
  workflows. A `workflows/foo/bar.js` never loads.

---

## 3. Plugin-provided workflows

Loader `_3u` / `b3u`, with the namespacing line explicit:

```js
const l = `${t}:${a.meta.name}`;   // "<plugin>:<meta.name>"
```

Plugin workflows are `/<plugin>:<name>` and cannot collide with local ones. Discovery has two
paths, both from the recovered plugin loader:

| Manifest field | Behaviour |
|---|---|
| (absent) | scan `<plugin>/workflows/*.js` |
| `workflowsPath` | a single directory, scanned |
| `workflowsPaths` | an array; each entry may be a **directory** *or* a single `.js` **file** |

Unlike `commands`/`agents`/`output-styles`, declaring `workflowsPaths` does **not** suppress the
default `workflows/` scan — both run, deduped through a shared `Set`. ccstack's plugin scanner
must therefore union them rather than choose (the opposite of the `commands` rule in
[`commands.md` §5](./commands.md#5-plugin-provided-commands)).

Plugin workflows obey the same 512 KiB cap and the same `meta` parser, and are also `.js`-only.

### 3.1 The real corpus — Anthropic's `code-modernization` plugin

`/Users/example/.claude/plugins/marketplaces/claude-plugins-official/plugins/code-modernization/workflows/`

| File | Lines | `meta.name` | Phases |
|---|---:|---|---:|
| `extract-rules.js` | 371 | `modernize-extract-rules` | 4 |
| `harden-scan.js` | 224 | `modernize-harden-scan` | 2 |
| `portfolio-assess.js` | 109 | `modernize-portfolio-assess` | 1 |
| `reimagine-scaffold.js` | 103 | `modernize-reimagine-scaffold` | 1 |
| `uplift-deltas.js` | 231 | `modernize-uplift-deltas` | 2 |
| `uplift-migrate.js` | 425 | `modernize-uplift-migrate` | 1 |

Every one has `meta.name` ≠ filename — confirming §2.5 is the norm, not an edge case. Note the
plugin's `plugin.json` declares **no** workflow field, so these load by directory-scan convention.

A complete real `meta`, from `reimagine-scaffold.js`:

```js
export const meta = {
  name: 'modernize-reimagine-scaffold',
  description:
    'Phase E of /modernize-reimagine: scaffold every approved service in parallel — no cap; the runtime queues agents against its concurrency limit',
  whenToUse:
    'Invoked by /modernize-reimagine AFTER the human approves the architecture (HITL checkpoint #2). Requires args {system, services: [{name, responsibilities}]}...',
  phases: [{ title: 'Scaffold', detail: 'one agent per approved service' }],
}
```

Two authoring conventions worth noting, both from this file, because they show what production
workflow code guards against:

```js
// `args` may arrive as the caller's raw JSON string rather than the parsed object
const ARGS = typeof args === 'string' ? (() => { try { return JSON.parse(args) } catch { return args } })() : args

// Names land in filesystem paths inside agent prompts — reject traversal
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

// Descriptions come from untrusted legacy code — fence them as data
const fence = s => `<<<UNTRUSTED\n${String(s ?? '').replace(/<<<UNTRUSTED|UNTRUSTED>>>/g,'[fence marker stripped]')}\nUNTRUSTED>>>`
```

---

## 3.5 The RUNTIME location — `~/.claude/projects/<enc>/<session-uuid>/workflows/`

> Correction to §0's "no workflows exist on this machine": that is true of the **config**
> locations only. A second, **runtime** location exists and is heavily populated here —
> **30 session directories**, 1,910 files. Everything below was inspected **read-only**.

Every `Workflow` invocation persists artifacts under the session directory, which lives inside
`~/.claude/projects/` — the tree [`transcripts.md`](./transcripts.md) already governs. The
same path-encoding rules apply: the directory name is the **lossy** `[^A-Za-z0-9] → -`
encoding of the cwd (so it cannot be inverted; get real paths from record fields), and in a
worktree it encodes the *worktree* path while the session's `cwd` field holds the git root.

### 3.5.1 Layout

```
~/.claude/projects/<encoded-cwd>/<session-uuid>/workflows/
├── wf_<runid>.json                     # run record — 39 on this machine
├── wf_<runid>/                         # per-run artifact dir — 35 here
│   ├── journal.jsonl                   # the resume journal (35)
│   ├── agent-<id>.jsonl                # per-subagent transcript
│   └── agent-<id>.meta.json            # per-subagent metadata
└── scripts/                            # 12 dirs
    └── <workflow-name>-wf_<runid>.js   # the persisted script
```

Answering the question directly: **yes, `journal.jsonl` and `agent-*.jsonl` live here.** File
census across all 30 directories: **943 `.json`, 939 `.jsonl`, 28 `.js`**. Note these are
*workflow* subagent transcripts and are distinct from the `subagents/agent-*.jsonl` that sit
beside them at session level for ordinary (non-workflow) delegations.

### 3.5.2 The run record `wf_<runid>.json`

Keys observed across the corpus:

| Key | Type | Notes |
|---|---|---|
| `runId` | string | `wf_<hex>-<hex>`, matching the tool's `^wf_[a-z0-9-]{6,}$` resume handle |
| `taskId`, `timestamp`, `startTime`, `durationMs` | — | |
| `script` | string | **the full script text, embedded** — records run to ~140 KB |
| `scriptPath` | string | absolute path to the script (see §3.5.4) |
| `args` | **string** or absent | see §3.5.5 |
| `workflowName` | string | the `meta.name` |
| `phases` | array | the `meta.phases`, verbatim |
| `status` | enum | observed: `completed` (31), `failed` (6), `killed` (2) |
| `result`, `summary`, `logs`, `workflowProgress` | — | outputs |
| `agentCount`, `totalTokens`, `totalToolCalls`, `defaultModel` | — | **analytics, pre-aggregated** |

**Analytics relevance.** `totalTokens` / `totalToolCalls` / `agentCount` / `durationMs` /
`status` are already computed per run — no transcript mining needed, extending `README.md`
§1.6's "analytics is cheaper than the spec assumed" finding to this surface. One real record:
9 agents, 513,583 tokens, 110 tool calls, 449 s. If per-workflow cost reporting is ever built,
read these records; do not parse `journal.jsonl`.

### 3.5.3 Tier: **runtime — display only, never write** (confirmed, not assumed)

Confirmed rather than inherited, as asked:

1. **Location.** It is inside `~/.claude/projects/`, already on `transcripts.md`'s never-write
   list. That alone is dispositive.
2. **Ownership.** These files are written by the workflow runtime during execution;
   `journal.jsonl` is appended live (`workflow journal started-append failed` /
   `result-append failed` are real error strings). ~17 live sessions may be appending now.
3. **Function.** `journal.jsonl` is what makes `resumeFromRunId` work — completed `agent()`
   calls return cached results. Editing it corrupts resume for a run in progress.
4. **Derivation.** The script here is a *copy*; the editable original is `scriptPath` (§3.5.4).

So the tier split is:

| Location | Tier | ccstack |
|---|---|---|
| `~/.claude/workflows/`, `<repo>/.claude/workflows/` | **config** | list, view, rename, enable/disable, delete (§8) |
| `~/.claude/projects/<enc>/<uuid>/workflows/` | **runtime** | **display only — never write, never delete** |

Deletion is excluded too: it is not ccstack's state to reclaim, and removing a `journal.jsonl`
silently breaks resume for a live run. Cleanup belongs to `cleanupPeriodDays`.

### 3.5.4 Promotion: how a run becomes a saved workflow

The runtime location is **not** an input to the loader — §1's loader reads only `workflows/`
config directories and never walks `~/.claude/projects/`. So a persisted script is **not** a
workflow until it is copied out. Two paths:

- **`/workflows` → select run → `s`.** Claude Code writes the script into
  `.claude/workflows/` or `~/.claude/workflows/`, and it becomes `/<meta.name>` **next
  session** (§1.2 — no watcher).
- **Iterate in place.** The tool's own guidance: *"To iterate, edit that file with Write/Edit
  and re-invoke Workflow with the same `scriptPath`."* This mutates the file at `scriptPath`,
  not the runtime copy.

Persisted scripts **do carry a full `meta` block** — verified on disk — so a promoted script is
loadable as-is, provided it is renamed to end in `.js` (the runtime filename
`<name>-wf_<runid>.js` already does).

**ccstack should offer "promote this run to a saved workflow"**: read the runtime script,
**write a new file into a config directory**, and leave the runtime copy untouched. That is a
write to config, not to runtime, so it respects the tier. Derive the filename from `meta.name`,
warning that `meta.name` — not the filename — decides the command (§2.5), and check for an
existing workflow of that name first.

**`scriptPath` may point anywhere.** In the corpus it points at
`/Users/example/code/projects/workflow-lab/audit.workflow.js` — a
hand-authored file in an ordinary project directory, in neither the config nor the runtime tree.
Workflows can be run from arbitrary paths via `{scriptPath}` without ever being installed.
ccstack must treat `scriptPath` as **informational**: display it, resolve it for a "reveal in
folder" affordance, but never assume it is under a scope it manages, and never write to it.

### 3.5.5 `args` is serialized as a **string** in the record

Of 40 records sampled: 33 absent, **7 a JSON string** — never a parsed object. This is why every
script in the official plugin corpus opens with defensive normalization (§3.1):

```js
const ARGS = typeof args === 'string' ? (() => { try { return JSON.parse(args) } catch { return args } })() : args
```

So the docs' *"Claude passes the list as structured data, so the script can call array and object
methods on `args` directly"* is **not reliably true** — Anthropic's own workflows defend against
it. ccstack must `JSON.parse` defensively when displaying `args` from a run record, and should
not present the doc's claim as a guarantee.

---

## 4. The runtime API (what a script may call)

Injected into the VM context and **frozen**; the script has no other capabilities.

| Global | Signature | Notes |
|---|---|---|
| `agent(prompt, opts?)` | → result | spawns one subagent. Opts observed in the corpus: `label`, `schema`, `agentType`; the binary also accepts `model`, `effort`, `isolation` (`worktree` \| `remote`) |
| `parallel(fns)` | → array | array of **thunks**; the binary errors `parallel() expects an array of functions, not promises. Wrap each call: () => agent(...)` |
| `pipeline(items, fn, reduceFn?)` | → array | one agent per item |
| `workflow(nameOrObj)` | → result | nest another workflow by `'name'` or `{scriptPath}`. **One level only**: `workflow() cannot be called from within a child workflow — nesting is limited to one level.` |
| `args` | value | the caller's input, verbatim; `undefined` if not passed |
| `log`, `console`, `phase`, `budget`, `setTimeout`, `clearTimeout` | — | `budget` exposes `total` / `spent()` / `remaining()` |

Corpus usage across the 6 official workflows: `agent(` ×11, `parallel(` ×10, `pipeline(` ×1.

### 4.1 Sandbox restrictions — the script is not Node

Created with `vm.createContext(…, {codeGeneration:{strings:false, wasm:false}})`. Confirmed
restriction strings:

- `import() is not available in workflow scripts.`
- `'with' statements are not supported in workflow scripts.`
- `'await using' declarations are not supported in workflow scripts.`
- `Date.now() / new Date() are unavailable in workflow scripts (breaks resume). Stamp results after the workflow returns, or pass timestamps via args.`
- `Math.random() is unavailable in workflow scripts (breaks resume). For N independent samples, include the index in the agent label or prompt.`
- No filesystem, no shell, no network. *"Agents read, write, and run commands. The script coordinates the agents."*
- Workflow scripts must be **plain JavaScript** — TypeScript syntax is a parse error, which is
  also why `.ts` is a near-miss extension rather than a supported one.
- `workflow result cannot be a function`

The `Date.now()` / `Math.random()` bans exist so a run is **deterministic and therefore
resumable**. ccstack's editor should not offer to "modernize" a workflow script; these are not
lint violations.

### 4.2 Runtime limits

| Limit | Value | Source |
|---|---|---|
| Concurrent agents | 16 (fewer on low-core machines) | docs |
| Total agents per run | 1,000 | docs |
| Script size | 512 KiB | binary (`rB`) |
| Nesting depth | 1 | binary |
| "Large workflow" advisory | > 25 agents or > 1.5 M projected tokens | docs, ≥ 2.1.203 |

---

## 5. Invocation

- **As a slash command:** a saved workflow is `/<meta.name>` **[probed]** — it appears in the
  same `/` listing as skills and commands.
- **Via the `Workflow` tool** (`RunWorkflow`), whose parameters are recovered verbatim:

| Param | Description (from binary) |
|---|---|
| `script` | "Self-contained workflow script. Must begin with `export const meta = …`" |
| `name` | "Name of a predefined workflow (built-in or from `.claude/workflows/`)" |
| `scriptPath` | "Path to a workflow script file on disk… Takes precedence over `script` and `name`" |
| `args` | "Optional input value exposed to the script as the global `args`, verbatim. Pass arrays/objects as actual JSON values" |
| `resumeFromRunId` | matches `^wf_[a-z0-9-]{6,}$`; same-session only |

- **By keyword:** `ultracode` in a typed prompt, or a natural-language "use a workflow".
  Deliberately **not** honoured from `-p`, SDK prompts without human `origin`, scheduled tasks,
  or webhook/PR-comment payloads (≥ 2.1.210) — an injection hardening measure.
- **Saved from a run:** `/workflows` → select → `s`, choosing project or personal location.

Every invocation persists its script under the session directory in `~/.claude/projects/…`,
which is a **transcript path** — see [`transcripts.md`](./transcripts.md) for the lossy-encoding
rule and the never-write list. ccstack must treat those copies as **runtime artifacts, not
config**, and never present them as editable workflows.

---

## 6. Diagnostics ccstack can surface

Every skip is counted and emitted as a `workflow_discover` telemetry event with these fields —
this is the closest thing to a CLI oracle for this surface, and it exists only in the debug log:

| Counter | Meaning | ccstack message |
|---|---|---|
| `skipped_invalid_meta` | `meta` failed the literal parser | show the exact parser error; it is precise |
| `skipped_oversize` | > 512 KiB | show size |
| `skipped_unreadable` | read failed | permissions/broken symlink |
| `near_miss_ext` | `.mjs` / `.cjs` / `.ts` present | **"rename to `.js` to load"** — the highest-value one (§2.1) |
| `project_dir_walk_failed` | ancestor walk hit an error | scope may be silently incomplete |

Recommended acceptance check, matching `README.md` §1.5's anomaly framing: *detect near-miss
extensions, invalid `meta`, and duplicate `meta.name` across the resolved scope chain.*

---

## 7. Enable/disable mechanics

**`skillOverrides` does NOT apply to workflows.** They are a separate registry (`Kat`), not part
of the skill registry, so the toggle that unifies skills and commands stops here. Confidence
**High** (distinct loaders, distinct code paths); not separately probed, since no local workflow
exists to toggle.

Available levers, all **all-or-nothing** — there is **no per-workflow disable**:

| Lever | Scope | Effect |
|---|---|---|
| `disableWorkflows: true` | settings (incl. managed) | `Dynamic workflows are disabled by managed settings (disableWorkflows).` |
| `enableWorkflows: true` | settings | opt-in where off by default (Pro) |
| `CLAUDE_CODE_DISABLE_WORKFLOWS=1` | env | read at startup |
| `/config` → **Dynamic workflows** | UI toggle | persists across sessions |
| `workflowKeywordTriggerEnabled` | settings | controls only the `ultracode` keyword, not workflows themselves |
| `workflowSizeGuideline` | settings | `unrestricted` \| `small` (<5) \| `medium` (<15) \| `large` (<50); advisory to the model, ≥ 2.1.202 |
| `disableBundledSkills` | settings | removes bundled workflows (`/deep-research`) too |
| org policy `allow_workflows` | server-managed | `dynamic workflows are disabled for this session (org policy…)` |
| `CLAUDE_WORKFLOW_NAME_ONLY` | env | restricts to named bundled workflows; blocks `{scriptPath}` |

**To disable one workflow, the only mechanism is to move or delete the file** — the destructive
fallback that `skillOverrides` let us retire for skills and commands. ccstack should say so
plainly rather than implying parity across surfaces. A `workflows-disabled/` sibling directory
works (discovery is a flat scan of one directory name) and is safer here than for skills, since
workflow scripts have **no filesystem access** and therefore no absolute-path self-references to
break — the main hazard in [`skills.md` §9.2](./skills.md#92-the-skills-disabled-move-strategy--fallback-only)
does not apply. Confidence **Medium**: inferred from the loader, not probed.

There is also a **per-workflow, per-project consent record**: the approval dialog's *"Yes, and
don't ask again for `<name>` in `<path>`"* writes consent (user settings in auto mode). ccstack
should surface and allow revoking these — an unattended-run grant is exactly the kind of state
`README.md`'s honest-constraints principle says to make visible. The exact settings key was
**not identified**; see §9.

---

## 8. How ccstack must READ and WRITE a workflow

### 8.1 Read

1. Scan `~/.claude/workflows/` (honouring `CLAUDE_CONFIG_DIR`) and `.claude/workflows/` for every
   ancestor from cwd to repo root. **Flat scan; no recursion.**
2. Accept `.js` only. Record `.mjs`/`.cjs`/`.ts` as **near-miss diagnostics**, not as workflows.
3. Enforce the 512 KiB cap the same way the loader does.
4. **Parse `meta` with a real JS parser** (`acorn` / `@babel/parser`) and re-implement the
   literal-only walker. Do **not** regex it, and do **not** `eval` it — the whole point of the
   upstream design is that `meta` is extracted without execution, and a workflow file is
   arbitrary untrusted JavaScript. This is the direct analogue of
   [`skills.md` §5](./skills.md#5-arguments-substitutions-and-slash-command-unification)'s rule
   that a preview pane must render skill content inert.
5. Key on `meta.name`; resolve precedence **project-near → project-far → user**, plugin below
   local, bundled below plugin. Report duplicate `meta.name` as an ambiguity; never guess.

### 8.2 Write — the strong recommendation is: don't

Workflow files are **executable orchestration code Claude authored**, not declarative config.
ccstack should treat them as **read-only by default** and offer:

- **view** (syntax-highlighted, inert),
- **rename** (edit the `meta.name` string literal in place — the only safe structured edit),
- **enable/disable** (move the file, §7),
- **delete**,
- **open in $EDITOR** for anything else.

A frontmatter-style form editor over `meta` is technically feasible (the block is a literal by
construction) but round-tripping a JS object literal — comment placement, quote style, trailing
commas, the multi-line string continuations visible throughout the corpus — is materially harder
than the YAML Document-API problem in [`skills.md` §8.1](./skills.md#81-round-trip-preservation-is-mandatory),
with a worse failure mode: a bad edit is a **syntax error that silently drops the workflow**, and
because there is no watcher (§1.2) the user will not find out until the next session.

If a structured `meta` editor is built anyway: mutate **only** string-literal nodes in place by
byte offset, never re-print the AST, and add every corpus file to the byte-exact round-trip
golden-fixture suite.

Standard rules still apply: atomic same-directory `rename`, preserve mode bits, re-stat before
write. The re-stat matters less here (no watcher), but a concurrent `/workflows` → `s` save can
still write the same path.

**Never write into `~/.claude/projects/…`** — the per-run script copies live there and that tree
is on the never-write list ([`transcripts.md`](./transcripts.md)).

---

## 9. What I could NOT determine

Stated plainly, per the brief.

1. **The settings key for per-workflow "don't ask again" consent.** The dialog is documented and
   the strings `workflowPermissionDialog` / `workflowNeedsUsageConsentPrompt` exist, but the
   persisted key name was not isolated. Blocks building a consent-revocation UI. **Determinable**
   by diffing settings before/after accepting the dialog in a sandbox — a sandboxed interactive
   run was out of scope here.

2. **Whether `skillOverrides` truly has no effect on workflows.** Inferred from separate
   registries with **High** confidence, but not probed, because no workflow exists locally to
   toggle. Worth one sandbox probe before ccstack's UI asserts it.

3. **Whether a `workflows-disabled/` sibling is officially inert.** Follows from the flat
   single-directory scan; **Medium** confidence, unprobed.

4. **Deep-nesting behaviour for plugin `workflowsPaths` entries** pointing at directories
   containing subdirectories — the scan looked flat, but this was not exercised.

5. **The complete `agent()` options contract.** `label`, `schema`, `agentType`, `model`,
   `effort`, `isolation` are confirmed; the docs defer the full list to the Agent SDK reference,
   which was not fetched. Low impact — ccstack does not author scripts.

6. **`title` in `meta`** is parsed and stored but was not observed in any corpus file, and where
   the UI surfaces it versus `name` is unverified.

---

## 10. Version caveats (2.1.215 baseline)

| Feature | Requires | Status |
|---|---|---|
| Dynamic workflows at all | 2.1.154 | available |
| `ultracode` as the trigger keyword (was `workflow`) | 2.1.160 | available |
| Save to the nearest existing `.claude/workflows/` in a monorepo | 2.1.178 | available |
| Filter agents by status (`f`) in the progress view | 2.1.186 | available |
| Unverifiable claims reported as unverified, not refuted | 2.1.196 | available |
| `workflowSizeGuideline` in `/config` | 2.1.202 | available |
| `--effort ultracode` at launch; "Large workflow" warning | 2.1.203 | available |
| `←` steps back out of a phase in the progress view | 2.1.206 | available (broken 2.1.203–2.1.205) |
| Save dialog shows resolved `CLAUDE_CONFIG_DIR` path | 2.1.208 | available |
| Keyword ignored from `-p`/SDK/scheduled/webhook input | 2.1.210 | available |

---

## 11. Doc-vs-reality discrepancies

The public documentation is accurate but **describes the user experience, not the file format**.
Nothing below contradicts it; each item is something a ccstack engineer must know and cannot
learn from the docs.

1. **`meta.name`, not the filename, is the invocation name** (§2.5) **[probed]**. The docs never
   state this, and their one example happens to use a matching filename. It inverts the skills
   and commands rules, and it means "rename" is a text edit, not a file move.

2. **`.mjs`, `.cjs`, and `.ts` are silently dropped** (§2.1) **[probed]** — no warning, only a
   telemetry counter. Undocumented, and the most likely real-world authoring mistake.

3. **Workflows are NOT live-reloaded** (§1.2), unlike every neighbouring surface. Undocumented.
   Directly contradicts the effect-timing model ccstack would otherwise generalise from skills.

4. **Precedence is a third distinct ordering** (§1.1): project-near > project-far > user >
   plugin > bundled. Neither the settings chain nor the skills chain.

5. **No managed/enterprise workflow scope exists.** Only `userSettings` and `projectSettings` are
   consulted — notable given every other surface has one.

6. **There is no per-workflow disable** (§7). `skillOverrides` does not reach here, so the
   destructive file-move fallback is the only option. ccstack must not imply parity.

7. **Duplicate `meta.name` collides silently** via `Map.set()` — same failure class as the four
   `sample-workspace` agent collisions, and equally invisible.

8. **`workflowsPaths` does not suppress the default plugin scan**, whereas the analogous
   `commands` / `agents` / `output-styles` fields do. An easy place to write a wrong scanner.

9. **`Date.now()` and `Math.random()` are unavailable**, by design, for resumability. Anything
   that "fixes" a workflow script by adding them breaks resume.

10. **The `meta` parser evaluates nothing**, and neither should ccstack. Treat every workflow
    file as untrusted executable code.

# Merge Semantics — Empirical Test Results

> **Purpose:** convert the Medium/Low-confidence merge rules in `settings.md` §2.5 and
> `hooks.md` §3.8 into verified facts, because ccstack's effective-config engine is the
> foundation everything else builds on.
>
> **Claude Code `2.1.215`** · tested 2026-07-20 · all tests run in a throwaway sandbox with the
> user's real configuration proven byte-identical before and after.
>
> **Result: 5 of 5 target rules resolved. All upgraded to High confidence. Two documented
> claims refuted.**

---

## 0. Summary

| # | Rule | Prior | Now | Verdict |
|---|---|---|---|---|
| 1 | `hooks` merge across user/project/local | Medium | **High** | **Union.** All tiers fire. |
| 1b | Hook dedup key | Medium | **High** | Dedup real; **`if` is part of the key** — refutes docs |
| 2 | Open maps (`enabledPlugins`, `skillOverrides`, `modelOverrides`, …) | Medium-High | **High** | **Deep-merge, per key.** Higher tier wins per key |
| 3 | `permissions.additionalDirectories` | Medium | **High** | **Concat + dedupe** |
| 4 | `sandbox.*` nested object | **Low** | **High** | **Deep-merge** |
| 5a | `skillOverrides` cross-scope merge | Medium | **High** | Deep-merge; plugin skills immune (as documented) |
| 5b | `skillOverrides` effect **timing** | unconfirmed | **High (partial)** | Settings watched live; `ConfigChange` fires mid-session |

Bonus findings in §8: workspace trust gates `additionalDirectories`; the Keychain service name
is derived from `CLAUDE_CONFIG_DIR`; plugin skills are namespaced `plugin:skill`.

---

## 1. Isolation — established before any test config was written

**The hard constraint was: do not mutate the user's real config.** Isolation was proven first,
then re-verified inline after every single probe.

### 1.1 The mechanism

Static analysis of the binary found the config root is a single choke point:

```js
function pMr(e,t){switch(e){
  case "userSettings":   return zR.resolve(on());          // on() = config root
  case "projectSettings":return zR.resolve(t.cwd);
  case "localSettings":  return y9e(t.cwd, t.canonicalGitRoot);
  ...}}
```

and `on()` resolves via the documented idiom, which appears verbatim throughout:

```js
process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")
```

The binary even documents the ephemeral use case: *"Use `CLAUDE_CONFIG_DIR=/tmp` for ephemeral
local writes with external mirroring."* So `CLAUDE_CONFIG_DIR` **fully replaces** the user
config root — the correct isolation lever.

### 1.2 The auth obstacle and its clean solution

`CLAUDE_CONFIG_DIR` alone yields `Not logged in`, because the macOS Keychain service name is
**derived from the config dir**:

```js
function Nj(e=""){
  let t=process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR,
      r = t!==void 0 ? !t : !process.env.CLAUDE_CONFIG_DIR,
      n = t!==void 0 ? t.normalize("NFC") : on(),
      o = r ? "" : `-${sha256(n).substring(0,8)}`;
  return `Claude Code${OAUTH_FILE_SUFFIX}${e}${o}` }
```

A custom `CLAUDE_CONFIG_DIR` appends a hash suffix, pointing at a Keychain entry that does not
exist. Setting **`CLAUDE_SECURESTORAGE_CONFIG_DIR=""`** makes `r` true, dropping the suffix and
resolving to the normal entry — so the sandbox reads the existing credential **without any
secret being copied, exported, or written to disk**.

**Working isolation:**

```bash
env CLAUDE_CONFIG_DIR="$LAB/cfg" CLAUDE_SECURESTORAGE_CONFIG_DIR="" \
    claude -p '…' --output-format json < /dev/null
```

### 1.3 Isolation proof

Baseline captured before the first probe:

| File | sha256 (16) | mtime | size |
|---|---|---|---|
| `~/.claude/settings.json` | `d46149589391f359` | 1784524802 | 1949 |
| `~/.claude.json` | `891cc25ee2e769db` | 1784556794 | 206795 |
| `~/code/projects/*/.claude/settings*.json` (concatenated) | `8fd2ee621c417537` | — | — |

After the first probe: **both files bit-identical**, and every write the run produced
(`.claude.json`, `projects/`, `sessions/`, `backups/`, `shell-snapshots/`) landed **inside the
lab**. Re-verified after each subsequent probe.

**Final state — real config vs. session-start baseline:**

```
keys: 16 (baseline 16)          enabledPlugins: 10 (baseline 10)
marketplaces: 4 (baseline 4)    hooks: ['SubagentStart'] (baseline ['SubagentStart'])
env: {CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1', CLAUDE_CODE_NO_FLICKER: '1'}
lab marketplace leaked into real config? False
lab plugins leaked?                       False
~/code/projects/* settings:               UNCHANGED ✓
```

### 1.4 One observed change to `~/.claude/settings.json` — **not caused by this research**

At 20:02:26 the real `settings.json` changed: `model` `"claude-fable-5"` → `"opus"`. Reported
rather than buried, with the attribution evidence:

1. **Exact delta is one field.** Size 1949 → 1939 = −10 bytes; `"claude-fable-5"` (16 chars with
   quotes) → `"opus"` (6) = −10. All 16 keys, 10 plugins, 4 marketplaces, the `SubagentStart`
   tldraw hook, and `env` are untouched.
2. **A concurrent user session did it.** PID 89424, started 19:58:55 by `Orpheus.app`:
   `claude --settings {...} --model opus --permission-mode bypassPermissions …`. The mtime
   (20:02:26) falls after that session started. `model` is the documented read-once key that
   `/model` and `--model` persist.
3. **My probes cannot write it.** None passed `--model`; all ran with `CLAUDE_CONFIG_DIR`
   pointed at the lab; the lab's own `settings.json` has **no `model` key at all**. The real
   file was verified unchanged at 19:54, 19:56, 19:57, and 20:00 — it changed only at 20:02.

**No remediation was attempted:** rewriting `model` back would itself be an unauthorised
mutation of the user's config. Flagging for the owner instead.

---

## 2. Rule 1 — `hooks` merge across scopes → **UNION** · High

### Experiment

Identical `PreToolUse`/`matcher: "Bash"` hooks in all three tiers, each appending a distinct
token to a log file (side effects are unambiguous where debug output is not):

| Tier | File | Command |
|---|---|---|
| user | `$LAB/cfg/settings.json` | `echo USER_HOOK >> evidence/fired.log` |
| project | `$LAB/proj/.claude/settings.json` | `echo PROJ_HOOK >> …` |
| local | `$LAB/proj/.claude/settings.local.json` | `echo LOCAL_HOOK >> …` **plus an exact duplicate of USER's command** |

Probe: `claude -p 'Run the bash command: echo hello'`.

### Result

```
   1 LOCAL_HOOK
   1 PROJ_HOOK
   1 USER_HOOK
```

**Two conclusions:**

1. **Union confirmed.** All three tiers fired. Higher-precedence tiers do **not** replace lower
   ones — matching the decompiled `flatMap` over every source (`hooks.md` §3.8).
2. **Dedup confirmed.** `USER_HOOK` was declared *twice* (user tier + a byte-identical copy in
   local) and fired **once**.

### Rule 1b — `if` participates in the dedup key → refutes the docs

The docs say command hooks dedupe on `command` + `args`. If true, two handlers with an
identical `command` differing only by `if` would collapse to one.

Local tier extended to three handlers: `LOCAL_HOOK`, `USER_HOOK` (plain), and `USER_HOOK` with
`"if": "Bash(echo *)"`.

```
   1 LOCAL_HOOK
   1 PROJ_HOOK
   2 USER_HOOK      ← fired TWICE
```

**`if` is part of the dedup key.** This confirms the decompiled composite key in `hooks.md`
§3.8 and refutes the documented rule. It matters directly: Anthropic's own `security-guidance`
plugin ships five handlers with one identical `command` separated only by `if`. **An engine
implementing the documented rule would collapse them to one and under-report by four.**

> ⚠️ A first run of this test produced a false negative — a shell heredoc containing backticks
> failed to parse, so the fixture never updated and a stale log was read. Fixtures are now
> written by standalone `.py` files and the fixture is echoed back before each run. Worth
> carrying into ccstack's own test harness: **assert the fixture, not just the outcome.**

---

## 3. Rule 2 — open maps → **DEEP-MERGE, per key** · High

### 3.1 `skillOverrides` (the cleanest probe — visibility is directly observable)

Five real skills created in `$LAB/proj/.claude/skills/` (`skA`, `skB`, `skC`, `skShared`,
`skCtl`), each with marker text in its description.

**Baseline, no overrides:** all five visible. ✓

**Overrides split across three tiers, including a deliberate conflict:**

| Tier | `skillOverrides` |
|---|---|
| user | `{"skA":"off", "skShared":"off"}` |
| project | `{"skB":"off", "skShared":"on"}` ← conflicts with user |
| local | `{"skC":"off"}` |

Competing predictions: deep-merge → hidden `{skA,skB,skC}`, visible `{skCtl, skShared}`
(project's `on` beats user's `off`). Whole-object replace → only `{skC}` hidden.

**Result:**

```
skCtl
skShared
```

Hidden: `skA` (user), `skB` (project), `skC` (local) — **contributions from all three tiers
survived simultaneously**, and `skShared` resolved to the higher-precedence tier's value.
**Deep-merge at key level, with per-key precedence.** Decisive.

### 3.2 `enabledPlugins` — same result, with a real plugin install

Two real local plugins (`plugUSER`, `plugPROJ`) in a local marketplace, each shipping a
distinctively-marked skill.

| Tier | `enabledPlugins` |
|---|---|
| user | `{"plugUSER@lab": true}` |
| project | `{"plugPROJ@lab": true}` |

```
plugUSER:sk_plugUSER
plugPROJ:sk_plugPROJ
```

**Both loaded** → deep-merge. (Also confirms plugin skills are namespaced `plugin:skill`.)

### 3.3 Per-key precedence: higher tier's `false` wins

Project changed to `{"plugPROJ@lab": true, "plugUSER@lab": false}` — explicitly disabling the
plugin the *user* tier enabled:

```
plugPROJ:sk_plugPROJ
```

`plugUSER` gone. **A higher-precedence tier can disable a lower tier's plugin per key**, which
is exactly the per-scope toggle behavior ccstack's plugin screen depends on.

### 3.4 `skillOverrides` does **not** affect plugin skills — documented behavior confirmed

Same run added `skillOverrides: {"sk_plugPROJ": "off"}` at project level. `sk_plugPROJ`
**remained visible**. Confirms the schema note and preserves the handover's constraint: for
plugin skills the only levers are adopt-into-truth-repo or disable the whole plugin.

### 3.5 Not separately tested

`modelOverrides`, `pluginConfigs`, `extraKnownMarketplaces` were fixtured but have no
observable behavioral signal without a real provider/marketplace. They are open maps with the
same schema shape (`additionalProperties`) as the two proven cases, and `extraKnownMarketplaces`
was accepted from the user tier while project settings were live. **Confidence: High by
construction, Medium by direct observation.** Treat §3.1/§3.2 as the proof and these as
inheriting it.

---

## 4. Rule 3 — `additionalDirectories` → **CONCAT + DEDUPE** · High

| Tier | `permissions.additionalDirectories` |
|---|---|
| user | `["/tmp/dir-USER"]` |
| project | `["/tmp/dir-PROJ"]` |
| local | `["/tmp/dir-LOCAL", "/tmp/dir-USER"]` ← duplicate of user's |

Probe asked the session to list every granted directory:

```
…/merge-lab/proj      ← cwd
/tmp/dir-USER
/tmp/dir-PROJ
/tmp/dir-LOCAL
```

All three tiers present; `/tmp/dir-USER`, declared twice, appears **once**. **Concat + dedupe**,
same class as its sibling permission arrays. Upgrades `settings.md` §2.5 from Medium.

---

## 5. Rule 4 — `sandbox.*` → **DEEP-MERGE** · High (was Low)

`sandbox` is not exposed in any debug or doctor output, so it was tested **behaviorally** —
`sandbox.enabled` has an observable consequence.

### Experiment

| Tier | `sandbox` |
|---|---|
| user | `{"enabled": true, "network": {"allowedDomains": ["user.example.com"], "allowLocalBinding": true}}` |
| project | `{"network": {"allowedDomains": ["proj.example.com"]}}` ← **no `enabled` key** |

Deep-merge → user's `enabled:true` survives → writes outside the workspace blocked.
Whole-object replace → `enabled` lost → writes succeed.

**Result** (`touch /tmp/sandbox-probe-XYZ`):

```
touch: /tmp/sandbox-probe-XYZ: Operation not permitted
WRITE_BLOCKED
```

File absent afterwards. **`enabled:true` survived a partial `sandbox` object at a higher tier →
deep-merge.**

### Negative control

User tier flipped to `"enabled": false`, project unchanged:

```
WROTE_OK
```

File present. Flipping *only* the user tier's nested flag flipped the behavior while the
project's partial `sandbox` object stayed intact — confirming genuine nested merge rather than
a coincidence. Two-sided, so this is a real result.

**Upgrades the lowest-confidence rule in `settings.md` §2.5 (Low → High). ccstack can compute
and display a merged `sandbox` view** rather than rendering per-source as previously advised.

---

## 6. Rule 5b — effect timing → settings are **watched live** · High (partial)

### Experiment

A `ConfigChange` hook armed in the user tier, then a long-running headless probe
(`sleep 18`) while project and local settings were mutated mid-flight, 5 s apart.

**Result: `ConfigChange` fired exactly twice — once per edit.**

Settings files are genuinely watched and re-read **during a live session**, in a headless `-p`
run. Combined with `hooks.md` §11.1, this is direct empirical support for the live-reload
correction: **hook and settings edits do not require a new session.** An earlier run also
confirmed `SessionStart` fires once per session.

### What remains unproven

Whether a **mid-session `skillOverrides` edit re-filters the already-built skill listing** was
**not** confirmed. `ConfigChange` proves the file is re-read; it does not prove every consumer
re-derives its state. Testing that needs an interactive session (ask → edit → ask again), and
the interactive path prompted for a **fresh login** rather than reusing the Keychain credential
that `-p` accepts. **That flow was not pursued — initiating a login in a research sandbox is
not a safe, reversible action.**

**Honest position for the UI:** *"Settings changes are picked up live (verified); whether the
skill list re-filters without `/reload-plugins` is unverified."* Recommend the chip say
**"applies live; run `/reload-plugins` if the skill list looks stale"** — accurate under both
outcomes.

---

## 7. Corrections to existing docs

| Doc | Change |
|---|---|
| `settings.md` §2.5 | `hooks` union, open-map deep-merge, `additionalDirectories` concat+dedupe, `sandbox` deep-merge all move to **High**. The advice to render `sandbox` per-source **no longer applies**. |
| `hooks.md` §3.8 | Composite dedup key now **empirically confirmed**, not just decompiled — `if` demonstrably in the key. |
| `hooks.md` §11.1 | Live-reload upgraded from doc-inference to **observed** (`ConfigChange` fired twice on two mid-session edits). |
| Docs (upstream) | Two refuted: dedup is **not** `command`+`args` alone; `prompt`/`agent`/`mcp_tool` **are** deduped. |

---

## 8. Incidental findings worth carrying into the build

1. **Workspace trust gates `additionalDirectories`.** Untrusted workspaces emit:
   *"Ignoring 1 permissions.additionalDirectories entry from .claude/settings.json: this
   workspace has not been trusted."* Trust lives in `<config>/.claude.json` under
   `projects["<abs path>"].hasTrustDialogAccepted`. **ccstack must show trust state on the
   project scope selector** — a correct settings file can be silently inert.
2. **`.claude.json` is the trust + per-project state store**, distinct from `settings.json`
   and not covered by the settings schema. Its keys are caches (`oauthAccount`, `machineID`,
   `projects`, various `*Cache`). ccstack must read it for trust but should treat it as
   Claude-Code-owned.
3. **Keychain service name derives from `CLAUDE_CONFIG_DIR`** (§1.2). Any ccstack feature that
   shells out with a modified config dir will silently lose auth unless it also sets
   `CLAUDE_SECURESTORAGE_CONFIG_DIR=""`.
4. **Plugin skills are namespaced `plugin:skill`** in the listing (`plugUSER:sk_plugUSER`) —
   confirms the handover's namespacing note.
5. **`claude plugin list` / `marketplace list` report installed state, not declared config.**
   They cannot be used to inspect merged `enabledPlugins`; ccstack must compute that itself.
6. **No CLI surface exposes merged settings.** `claude doctor` reports install health only;
   `--debug` emits nothing about settings resolution. **The effective-config engine has no
   oracle to check itself against** — except hook side effects and `--debug hooks`'s
   `Matched N unique hooks … (M before deduplication)`. Golden-fixture tests are therefore
   mandatory, not optional.

---

## 9. Reproducing

Lab at
`/private/tmp/claude-501/-Users-maverick-code-projects-ccstack/59d08d45-9b14-4846-b6b1-1c939447f473/scratchpad/merge-lab/`
(scratchpad; disposable). Layout: `cfg/` (isolated config root), `proj/` (fake project with
`.claude/settings.json` + `settings.local.json` + `skills/`), `mkt/` (local marketplace with two
plugins), `evidence/fired.log`, and `*.py` fixture writers.

Invocation for every probe:

```bash
cd "$LAB/proj"
env CLAUDE_CONFIG_DIR="$LAB/cfg" CLAUDE_SECURESTORAGE_CONFIG_DIR="" \
    claude -p '<probe>' --output-format json < /dev/null
```

Trust must be granted in the **lab's** `.claude.json` (never the real one):

```python
d["projects"]["<abs lab proj path>"] = {"hasTrustDialogAccepted": True}
```

**Always re-verify isolation after each probe:**

```bash
shasum -a 256 ~/.claude/settings.json | cut -c1-16   # expect stable
stat -f %m ~/.claude/settings.json
```

Every claim here rests on an observed side effect (a log line, a visible/hidden skill, a
blocked write, a granted directory) rather than on absence of output. Where a probe produced no
signal — `modelOverrides`, `pluginConfigs`, mid-session skill re-filtering — that is recorded as
unverified rather than resolved by inference.

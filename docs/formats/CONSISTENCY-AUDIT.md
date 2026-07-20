# Cross-doc consistency audit

> **Scope:** all 26 docs in `docs/formats/` — 14,239 lines, written by five agents across two
> waves. **Claude Code `2.1.215`** · audited 2026-07-20 · everything read-only; nothing in the
> live config was modified. Disagreements were resolved against the 2.1.215 Mach-O binary
> (`strings -a`) where evidence existed.
>
> **Headline: the corpus is in better shape than expected.** Zero direct contradictions on
> effect timing. Zero write-safety tier conflicts. Zero merge-semantics drift. The real finding
> is **category 3** — 8 settings keys missing from `settings.md` §3, all binary-confirmed — plus
> **6 stale cross-references** and **3 genuine gaps** where no doc makes a claim at all.
>
> **Nothing here blocks the implementation plan.** The fixes are additive: complete one table,
> repoint six citations, commission three small answers.

---

## 0. Summary

| # | Category | Findings | Severity | Blocks plan? |
|---|---|---|---|---|
| 1 | Direct contradictions | **0 contradictions**, 3 unstated gaps | Low | No |
| 2 | Merge-semantics drift | **0 drift** — 1 stale sentence in the *superseded* source | Low | No |
| 3 | **Settings keys missing from `settings.md` §3** | **8 keys**, all binary-confirmed | **Medium** | No — but fix before the settings editor is built |
| 4 | Terminology | **Consistent.** 8 docs use the canonical enum; 0 synonyms invented | None | No |
| 5 | Stale cross-references | **6 broken** (4 unique targets) + 20 false positives | Low | No |

**Method note.** Category 3 was produced by extracting the 125 keys from `settings.md` §3's
tables, harvesting every backticked identifier from the other 25 docs, filtering to lines that
explicitly frame the identifier as a settings key, then checking each survivor against the
binary. The naive extraction returned 397 candidates — almost all transcript fields, keybinding
action names, and JSON-schema properties. **The filter matters:** an unfiltered list would have
sent someone to add `parentUuid` and `diffAddedWord` to the settings reference.

---

## 1. Direct contradictions

### 1.1 Effect timing — **no contradictions found**

Every per-surface timing claim agrees with `settings.md` §3.13. The two flagged live risks are
both false alarms: `hooks.md` and `workflows.md` are describing **different surfaces**, not
disagreeing about one.

| Surface | Claim | Doc + line | Agrees with §3.13? |
|---|---|---|---|
| Settings `hooks` | live-reload, no new session | `hooks.md:16-17`, `26-29` | **Yes** — §3.13 lists `hooks` under *live (watched)* |
| Plugin `hooks/hooks.json` | **not** live; plugin load/update | `hooks.md:732` | **Yes** — §3.13 covers settings keys only; plugin components are a separate surface |
| `permissions`, `env`, `statusLine`, `theme` | live | `statusline.md:246-249`, `themes-keybindings.md:132` | **Yes** |
| `outputStyle` | `/clear` or new session | `output-styles.md:152-153` | **Yes** — §3.13 *read-once → `/clear`* |
| `model` | read-once → `/model` | `models.md:34`, `156-167`, `474` | **Yes**, and `models.md:158` cites §3.13 explicitly |
| `fallbackModel`, `advisorModel` | read-once | `models.md:38-39`, `478` | **Yes** |
| MCP (all) | new session | `mcp.md:373-384` | **Yes** — §3.13 *read-once → new session* |
| Workflows | **next session** | `workflows.md:110-118`, `532` | **Yes** — no conflict; see below |
| Monitors | next session; **plugin update needs full restart** | `monitors.md:347-352` | **Yes** |
| LSP | next session; no watcher | `lsp.md:374-378` | **Yes** |
| Agents | live-reload | `agents.md:75-85` | **Yes** |
| Skills, commands | live-reload | `skills.md:107-112`, `commands.md:56-65` | **Yes** |
| Memory / `CLAUDE.md` | new session | `memory.md:358-365` | **Yes** |
| Channels | new process only | `channels.md:391-396` | **Yes** |
| Worktrees / `.worktreeinclude` | next worktree, no restart | `worktrees.md:239-248`, `488-493` | **Yes** — explicitly rejects the restart framing |
| Scheduled tasks / `loop.md` | next run / next iteration | `scheduled-tasks.md:129`, `348-353` | **Yes** |

**Why `hooks.md` vs `workflows.md` is not a conflict.** `settings.md` §3.13 classifies *settings
keys*. `hooks` is a settings key and lives in the *live (watched)* row. Workflows are
`.claude/workflows/*.js` **files**, not a settings key — §3.13 makes no claim about them.
`workflows.md:110` states the file has no watcher, and this audit confirms it: a `strings -a`
search for any workflow watcher or reload path returns nothing, while `watchPaths` (37 refs) and
`ConfigChange` (31 refs) exist for settings. **Both docs are right. Resolution: none needed.**

`workflows.md:117` is worth quoting into the plan as-is: *"the one surface among
skills/agents/commands/workflows that genuinely needs a restart."* That asymmetry is the actual
UI requirement.

#### 1.1.1 Gaps — surfaces with no timing claim anywhere

Not contradictions; **absences**. Each is an effect-status chip the UI cannot currently render.

| Surface | Gap | Recommended resolution |
|---|---|---|
| `workflowsPath` / `workflowsPaths` settings keys | `workflows.md` gives timing for the *files*, never for the *keys* that locate them | **Empirical test.** Likely read-once → new session (path resolution is startup-bound), but unverified. Until tested, chip must say *"unverified — assume next session"* |
| `lspServers` settings key | `lsp.md:378` covers `.lsp.json`; the settings key's own timing is unstated | **Empirical test.** Same family as `.lsp.json`; assume next session |
| `skillOverrides` re-filtering | `merge-semantics-tests.md:341-353` proves the file is re-read (`ConfigChange` fires) but **not** that the skill list re-derives | **Already correctly flagged as unverified.** Keep the recommended copy verbatim: *"applies live; run `/reload-plugins` if the skill list looks stale"* — accurate under both outcomes |

### 1.2 Write-safety tiers — **no conflicts found**

Every surface carries exactly one tier, and every doc-level claim matches
`surface-inventory.md` §2.2b.

| Surface | Tier | Asserted at | Conflicts |
|---|---|---|---|
| `~/.claude.json` | **Read-only** | `mcp.md:311`, `426`; `lsp.md:349`, `357`; `README.md` §1.3; `permissions.md` §9.5 | **None** — 4 docs, identical claim |
| Agent memory `MEMORY.md` | **Runtime — Claude writes**; read-only + delete | `agent-memory.md:28`, `217` | None |
| Transcripts | **Runtime — never write** | `transcripts.md` §4 | None |
| Managed settings / `managed-settings.d/` | **Read-only policy** | `managed-policy.md` §8.3; `hooks.md:854`; `marketplaces.md:579` | None |
| `blocklist.json` | **Read-only** | `marketplaces.md:668`, `821` | None |
| Plugin cache (`~/.claude/plugins/`) | **Read-only** | `agents.md:364`, `491`; `commands.md:308`; `output-styles.md:221` | None |
| `.mcp.json` | **Editable — ccstack-owned** | `mcp.md:317` (*"the one MCP file ccstack should freely write"*) | None |
| Settings files (all scopes) | **Editable — ccstack-owned** | `settings.md` §8; `mcp.md:315` | None |
| Themes / keybindings | **Editable — ccstack-owned, safe to write** | `themes-keybindings.md:444` | None |
| Output-style files | **Editable — ccstack-owned** | `output-styles.md:216` | None |
| `CLAUDE.md` / memory files | **Editable — least hazardous** | `memory.md:343` | None |
| Channels | **Read-only capability inventory** | `channels.md:355`, `371` | None |
| Workflows | **Editable — but JavaScript** | `workflows.md`; `surface-inventory.md` §2.2b | None |

**One nuance worth carrying into the scanner, not a conflict.** `agent-memory.md:317` warns that
a per-agent directory *"reads exactly like editable config. It is not."* The tier is
unambiguous in the doc; the risk is that a **generic directory-walking scanner** would classify
it by shape rather than by the tier table. **Resolution: the tier must be data in the scanner's
type model** (as `surface-inventory.md` §2.2b already says), never inferred from path shape.

**Two surfaces have a tier in `surface-inventory.md` but no owning doc** — `.worktreeinclude`
(covered by `worktrees.md`, which does not state a tier in those words) and *session
`workflows/scripts/`*. Neither is a conflict; both are single-source. Flagged only so the
scanner's tier table cites a doc for every row.

---

## 2. Merge-semantics drift

**No doc asserts a refuted behavior.** All three checks came back clean.

| Check | Result | Evidence |
|---|---|---|
| Does any doc still claim hook dedup is `command`+`args` **alone**? | **No.** Every mention is explicitly framed as *what the docs say* immediately before refuting it | `hooks.md:240` (*"The docs say only that…"*), `hooks.md:271` (*"…as documented, would wrongly collapse them"*), `hooks.md:955`, `merge-semantics-tests.md:163`, `README.md:172` |
| Does `monitors.md` use the corrected dedup key? | **Yes** — `monitors.md:55` states `command` + `args` + **`if`**, the post-refutation key | Correct |
| Does any doc still claim `prompt`/`agent`/`mcp_tool` are **not** deduped? | **No** | — |
| Does `sandboxing.md` rely on the retired "render per-source" advice? | **No** — `sandboxing.md:8` explicitly retracts it in the header banner | Correct |

### 2.1 One stale sentence — in the superseded source, by design

| Doc + line | Claim | Status | Resolution |
|---|---|---|---|
| `settings.md:158` | *"`sandbox.*` … **Confidence: Low.** ccstack should render sandbox config per-source and decline to compute a merged view."* | **Superseded** by `merge-semantics-tests.md` §5 (deep-merge, High, two-sided proof) | **Low priority.** `settings.md:137` heads the section *"Rules ccstack must treat as inferred, not verified"*, `merge-semantics-tests.md:362` records the correction, `README.md:168` records it, and `sandboxing.md:8` retracts it. A reader arriving at `settings.md` §2.5 cold could still be misled — **add a one-line superseded-by banner at §2.5**. Do not delete the text; it is the historical record of what was inferred vs. proven. |

Same pattern, benign: `settings.md:146` states hook dedup at **Confidence: Medium** in the same
"inferred, not verified" section. Covered by the same banner.

**Not drift — a correctly-scoped different rule.** `models.md:342`/`353`/`518` says
`fallbackModel` is *"not appended, not prepended, not deduped"* and must render **per-source with
the winner marked**. This is `settings.md` §2.4's documented non-merge trap, not the retired
sandbox advice. Two different keys, two different rules, both right. Likewise
`worktrees.md:262`, which scopes per-source rendering to two specific unprobed arrays and says
so.

---

## 3. Settings keys missing from `settings.md` §3 — **the actionable output**

`settings.md` §3 documents **125 keys** and is more complete than expected: 49 of 59 candidates
harvested from wave-2 docs were already present, including `skillOverrides`, `statusLine`,
`outputStyle`, `subagentStatusLine`, `worktree`, `sandbox`, `policyHelper`, and all
`allowManaged*Only` keys.

**8 keys are genuinely missing.** All 8 are confirmed present in the 2.1.215 binary.

| # | Key | Binary refs (bare / quoted) | Type | Scope | Semantics | Source doc |
|---|---|---|---|---|---|---|
| 1 | `lspServers` | 24 / **3** | object | all | Map of LSP server definitions. Also a `plugin.json` component key | `lsp.md:44` |
| 2 | `lspRecommendationDisabled` | 5 / **1** | boolean | user | Suppresses the LSP recommendation prompt. **Lives in `~/.claude.json`** → read-only | `lsp.md:349`, `357` |
| 3 | `lspRecommendationNeverPlugins` | 5 / **1** | array | user | Per-plugin "never recommend" list. **`~/.claude.json`** → read-only | `lsp.md:349` |
| 4 | `lspRecommendationIgnoredCount` | 8 / **2** | number | user | Ignore counter. **`~/.claude.json`** → read-only | `lsp.md:349` |
| 5 | `workflowsPath` | 5 / 0 | string | all | Location of the workflows directory | `workflows.md` |
| 6 | `workflowsPaths` | 4 / 0 | array | all | Plural variant. **Both exist in the binary** — §3.1 below | `workflows.md` |
| 7 | `skillListingMaxDescChars` | 3 / 0 | number | all | Truncation cap for skill descriptions in the listing | `skills.md` |
| 8 | `allowCrossMarketplaceDependenciesOn` | 4 / 0 | array | managed | Allowlist of marketplaces whose plugins may be depended on across marketplaces | `marketplaces.md`, `plugin-dependencies.md` |

**Plus one structural gap:**

| Key | Binary | Note |
|---|---|---|
| `experimental` | 93 bare / **8 quoted**, incl. `"experimental.workflows"` (1) and `experimental.tasks` (7) | **A namespace, not a leaf.** `monitors.md` and `plugins.md` reference `experimental.monitors`; `themes-keybindings.md` references `experimental.themes`. `settings.md` §3 has no `experimental` row at all, so **the whole namespace is undocumented.** At minimum add an `experimental` object row listing the four known sub-keys (`monitors`, `themes`, `workflows`, `tasks`) and mark it open/unstable. |

### 3.1 `workflowsPath` vs `workflowsPaths` — needs one probe

Both appear in the binary (5 and 4 refs). Neither is quoted, so neither could be confirmed as a
JSON key name from strings alone. Three possibilities: a singular/plural pair (like
`allowedMcpServers`), a rename with back-compat, or one being an internal variable rather than a
settings key.

**RESOLVED 2026-07-20 by the orchestrator — no sandbox probe needed.** Decompiled context from
the binary settles it; both are **plugin-manifest fields, not user settings keys**:

```js
if (D) u.workflowsPath = Rs.join(e, "workflows");        // default dir, set automatically
… "specified in manifest but" … if (Q.length > 0) u.workflowsPaths = Q;   // extra paths from manifest
if (o.workflowsPath) … ; if (o.workflowsPaths) for (let s of o.workflowsPaths) …  // both consumed
```

They sit beside `themesPaths` and `outputStylesPaths` in the same manifest-parsing routine, and
the final guard reads
`e.outputStylesPaths?.length || e.monitors?.length || e.workflowsPath || e.workflowsPaths?.length`
— a plugin-capability check, not a settings read. Neither key is quoted anywhere in the binary,
consistent with never being parsed as JSON settings.

**Conclusion: remove both from the missing-settings-keys list** (§3 count drops 8 → 6) and
document them in `plugins.md` as manifest component-path fields instead. `workflowsPath` is the
singular default; `workflowsPaths` is the plural manifest-declared extras — not a rename pair.

### 3.2 Three of the eight belong in a different table

`lspRecommendationDisabled`, `lspRecommendationNeverPlugins`, and `lspRecommendationIgnoredCount`
live in **`~/.claude.json`**, not `settings.json` (`lsp.md:349`). `settings.md` §3 is the
*settings schema* reference, and `settings.md` §1.3 explicitly scopes `~/.claude.json` out.

**Resolution: add them to `settings.md` §1.3's orientation list**, not §3 — flagged
**read-only** per the hard rule. Adding them to §3 would imply ccstack may write them, which
contradicts `lsp.md:357` (*"Never. They live in `~/.claude.json`"*). **This distinction is
load-bearing: getting it wrong routes a write at the one file with a blanket never-write rule.**

### 3.3 Net recommendation

Add to `settings.md` §3: `lspServers`, `workflowsPath`/`workflowsPaths` (after the probe),
`skillListingMaxDescChars`, `allowCrossMarketplaceDependenciesOn`, and an `experimental` object
row. Add to §1.3: the three `lspRecommendation*` keys, marked read-only. **Then §3's count moves
from 125 to ~130** and the header should say so.

---

## 4. Terminology

**Consistent. No synonyms invented.** Eight docs use Claude Code's own provenance enum, and the
three that discuss the convention all point the same way.

| Doc | Canonical-enum mentions | Note |
|---|---|---|
| `hooks.md` | 13 | `hooks.md:39` sets the rule: *"reuse this vocabulary verbatim so its provenance column matches `/hooks`, `/permissions`, and…"* |
| `workflows.md` | 10 | `workflows.md:72` has a per-scope **Provenance tag** column |
| `README.md` | 6 | §1.8 restates the rule |
| `channels.md` | 6 | `channels.md:355` tags managed gates `policySettings` |
| `permissions.md` | 5 | §8.3 gives binary-verified occurrence counts |
| `merge-semantics-tests.md` | 3 | — |
| `statusline.md` | 3 | — |
| `managed-policy.md` | 1 | §8.2 uses `policySettings` |

`commands.md:158` cites the rule by name rather than using the tokens — correct, since it defers
rather than inventing.

### 4.1 One vocabulary extension to record

`permissions.md:505` reports a **sixth** token verified in the binary that `hooks.md` §1.1 does
not list: **`remoteSettings`** (5 refs, plus `serverManagedSettings` ×3). Independently
re-confirmed by this audit.

| Token | Binary refs |
|---|---|
| `userSettings` | 201 |
| `policySettings` | 150 |
| `localSettings` | 147 |
| `projectSettings` | 111 |
| `flagSettings` | 77 |
| `remoteSettings` | **5** |

**Not a contradiction** — `hooks.md` §1.1 enumerated what it needed for hooks, and
server-managed settings are a policy-tier concern. **Resolution: add `remoteSettings` to
`hooks.md` §1.1's enum list** so there is one canonical roster. It matters for provenance
display: server-managed and file-based managed settings are **different sources that do not
merge** (`managed-policy.md` §1.1), so collapsing both to `policySettings` would hide which one
won.

---

## 5. Stale cross-references

An automated pass over all `doc.md §N` citations found 26 suspects. **20 are false positives**
— `cc-surface-facts.md` and `spec.md` exist in `docs/`, one level up from `docs/formats/`. The
checker only looked in `docs/formats/`.

**6 are real**, across 4 unique targets:

| # | Citing doc + line | Cites | Problem | Resolution |
|---|---|---|---|---|
| 1 | `marketplaces.md:299` | `plugins.md` §11.2 | `plugins.md` §11 exists (line 921, *"Doc-vs-reality discrepancies"*) but **has no numbered subsections** | Repoint to `plugins.md` §11 |
| 2 | `marketplaces.md:784` | `plugins.md` §11.6 | Same | Repoint to `plugins.md` §11 |
| 3 | `permissions.md:487` | `merge-semantics-tests.md` §8.6 | §8 is a flat numbered **list**; "8.6" means list item 6 (*"No CLI surface exposes merged settings"*) — correct content, non-existent heading | Rewrite as `merge-semantics-tests.md` §8, item 6 |
| 4 | `plugin-dependencies.md:373` | `merge-semantics-tests.md` §8.6 | Same | Same |
| 5 | `plugin-dependencies.md:742` | `merge-semantics-tests.md` §8.6 | Same | Same |
| 6 | `scheduled-tasks.md:101` | `monitors.md` §8.1 | Same pattern — `monitors.md` §8 is a flat list; item 1 is *"Whether monitor output is wrapped in an untrusted-data envelope"* | Rewrite as `monitors.md` §8, item 1 |

**All six cite the right content at a heading that does not exist.** None is a wrong-fact bug;
all are navigation friction. Items 3–6 share one root cause — **citing list items with
subsection syntax**.

**Recommendation for the house style:** either give `§N` lists real `###` subsections when they
will be cited, or standardise on *"§8, item 6"*. The former is better; these lists are cited 4
times already and `merge-semantics-tests.md` §8 in particular is load-bearing (it holds the
no-CLI-oracle finding that makes golden-fixture tests mandatory).

Checked and clean: `hooks.md` §3.8/§11.1, `settings.md` §2.5/§3.13/§4.x, `README.md` §1.x,
`merge-semantics-tests.md` §1/§4/§5/§6 — all resolve.

---

## 6. Marked for empirical test

Where two docs disagreed or none made a claim, and evidence could not settle it. **Not resolved
by picking.**

| # | Question | Why unresolved | Suggested probe |
|---|---|---|---|
| 1 | **`workflowsPath` vs `workflowsPaths`** — which is the real key, or both? | Both in the binary, neither quoted | `CLAUDE_CONFIG_DIR` sandbox: set each in turn, place a workflow in a non-default dir, check discovery |
| 2 | **Timing for `workflowsPath`/`workflowsPaths` and `lspServers`** | No doc claims it | Same sandbox: edit mid-session, observe whether the surface re-derives |
| 3 | **Does a mid-session `skillOverrides` edit re-filter the built skill list?** | `ConfigChange` proves re-read, not re-derivation (`merge-semantics-tests.md` §6) | Needs an **interactive** session; the interactive path prompted for a fresh login, which was correctly not pursued. **Leave unverified** until it can be done safely |
| 4 | **`experimental.*` sub-key inventory** | 93 binary refs; only 4 sub-keys identified across docs | `strings -a` targeted extraction, or the settings JSON schema if one ships |

**None of these blocks the plan.** Each has a safe default: treat 1–2 as *next session*, and
ship 3 with the already-recommended honest chip.

---

## 7. Recommended actions, in priority order

| # | Action | Owner doc | Effort | Priority |
|---|---|---|---|---|
| 1 | Add the 5 settings keys + `experimental` namespace row to §3; add the 3 `lspRecommendation*` keys to §1.3 as **read-only**; update the key count | `settings.md` | ~30 min | **High** — the settings editor is built off this table |
| 2 | Add a superseded-by banner at §2.5 pointing to `merge-semantics-tests.md` §5 | `settings.md` | 5 min | **High** — cheapest fix, removes the only genuinely misleading text |
| 3 | Probe `workflowsPath` vs `workflowsPaths` before documenting either | `workflows.md` | ~20 min sandbox | **High** — must precede action 1's workflow rows |
| 4 | Repoint the 6 stale cross-refs (§5) | 4 docs | 10 min | Medium |
| 5 | Add `remoteSettings` to the canonical provenance enum | `hooks.md` §1.1 | 5 min | Medium — affects the provenance column |
| 6 | Give cited `§N` lists real subsections, or adopt *"§N, item M"* | house style | — | Low |
| 7 | Cite an owning doc for every `surface-inventory.md` §2.2b tier row | `surface-inventory.md` | 15 min | Low |

---

## 8. What the audit did NOT find

Stated explicitly, because absence of findings is the useful result here and should not be
mistaken for absence of checking:

- **No two docs assign a surface conflicting effect timing.** 16 surfaces cross-checked against
  `settings.md` §3.13.
- **No two docs assign a surface conflicting write-safety tiers.** 13 surfaces; `~/.claude.json`
  is asserted read-only in 4 independent docs with identical wording.
- **No doc asserts a refuted merge rule.** The dedup refutation propagated correctly into
  `monitors.md`, which was written later and independently.
- **No doc invented provenance synonyms.**
- **No doc contradicts the binary** on any claim this audit spot-checked.

The corpus behaves like it was written against a shared source of truth rather than five
independent readings. The one place that shows — `settings.md` §2.5 still carrying its
pre-empirical confidence grades — is a *versioning* artifact, not a disagreement, and the
correction is already recorded in three other docs.

---

## 9. Method and limits

**Checks run:** key extraction from `settings.md` §3 tables (125 keys) and cross-doc identifier
harvest with an explicit-settings-key filter; regex sweep for timing vocabulary across all 26
docs; sweep for tier vocabulary; canonical-enum occurrence counts per doc; automated section-ref
resolution against every heading in `docs/formats/`; binary verification via `strings -a` for
every key in category 3 and every disputed claim.

**Limits — stated so this audit is not over-trusted:**

1. **Prose-level semantic contradictions are not fully covered.** The sweeps are keyword-driven.
   Two docs describing the same mechanism differently *without* using the flagged vocabulary
   would pass. Categories 1 and 2 targeted the two known-risk areas the task named and found them
   clean; a full semantic diff of 14k lines was not performed.
2. **Category 3's filter is conservative.** It requires an identifier to appear on a line that
   explicitly frames it as a settings key. A key mentioned only in a code block or a bare table
   cell would be missed. The 8 found are a **floor, not a ceiling.**
3. **`strings -a` proves a token exists in the binary, not that it is a live settings key.** Bare
   identifiers (no quotes) may be internal variables — which is exactly why
   `workflowsPath`/`workflowsPaths` is marked for test rather than documented.
4. **No behavior was executed.** No `claude` subprocess was run this session; verification is
   static analysis plus the existing empirical results in `merge-semantics-tests.md`.
5. **Isolation verified:** `~/.claude/settings.json` byte-identical before and after
   (`245c86278723f7d6`); no project settings modified; no managed path touched or created.

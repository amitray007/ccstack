# `sandbox` — Format Reference

> **Claude Code `2.1.215`** · researched 2026-07-20 · official docs cross-checked against the
> live corpus and the 2.1.215 Mach-O binary (`strings -a`). Everything read-only.
>
> **Merge behavior is settled.** `merge-semantics-tests.md` §5 empirically proved `sandbox.*`
> **deep-merges** (was the lowest-confidence rule in `settings.md` §2.5). The earlier advice to
> *"render sandbox config per-source and decline to compute a merged view"* is **retracted** —
> ccstack can and should compute a merged `sandbox` view.

**Relationship to `settings.md`.** §3.1 lists `sandbox`'s sub-key names as a schema inventory.
This document is the semantics: what each key does, OS-specific behavior, how the sandbox
composes with permissions and modes, and the ccstack read/write contract.

---

## 0. What the sandbox is, in one paragraph

The sandbox is an **OS-level boundary around Bash subprocesses** — Seatbelt on macOS,
bubblewrap on Linux/WSL2. It is *not* a permission mode and *not* a substitute for permission
rules. Permission rules decide **whether a tool call runs**, evaluated before execution from the
command string. The sandbox decides **what a running process can touch**, enforced by the kernel
on the process and all its children, *regardless of what the model actually chose to run*. That
last property is why it is the only real containment primitive in the system: a permission rule
that matches `Bash(npm test)` cannot stop `npm test` from reading `~/.ssh/id_rsa`; a sandbox
`denyRead` can.

**Scope limits (important):** the sandbox covers **Bash subprocesses only**. The Read, Edit, and
Write tools use the permission system directly and are **not** sandboxed. Subagents share the
parent session's sandbox configuration.

---

## 1. Platform support and dependencies

| Platform | Mechanism | Binary refs | Status |
|---|---|---|---|
| **macOS** | Seatbelt (`sandbox-exec`) | `seatbelt` ×2, `sandbox-exec` ×2 | Built in, **nothing to install** |
| **Linux** | bubblewrap (`bwrap`) + `socat` | `bwrap` ×34, `bubblewrap` ×16, `socat` ×44 | Requires two packages |
| **WSL2** | bubblewrap, same as Linux | — | Requires the same packages |
| **WSL1** | — | — | **Not supported** (bubblewrap needs kernel features WSL2 provides) |
| **Native Windows** | — | — | **Not supported.** Run inside WSL2. |

**Linux/WSL2 packages:** `bubblewrap` (filesystem isolation) and `socat` (relays traffic through
the sandbox proxy). `sudo apt-get install bubblewrap socat` / `sudo dnf install bubblewrap socat`.

**Optional seccomp filter** (`seccomp` ×81 in the binary) adds **Unix domain socket blocking**.
Install with `npm install -g @anthropic-ai/sandbox-runtime`. Without it, Unix socket blocking is
absent on Linux — a real gap, since §7.2 shows Unix sockets are a documented escape route.

`ripgrep` is bundled with the native binary. The `/sandbox` panel's **Dependencies** tab lists
what is missing. **The dependency check runs at startup**, so a restart is required after
installing packages.

**Ubuntu 24.04+ / AppArmor:** the default policy blocks bubblewrap's user namespaces. Check with
`sysctl kernel.apparmor_restrict_unprivileged_userns` — `1` means an AppArmor profile for
`bwrap` is required (see the official doc). `0` or "No such file or directory" means no action.

**macOS relevance for ccstack:** this machine is macOS 27.0.0. Seatbelt needs no dependencies,
so the Dependencies tab never appears here and ccstack's Linux dependency-status UI cannot be
dogfooded locally. Build it from the documented contract and mark it untested.

---

## 2. Complete key reference

Every key below verified present as an identifier in the 2.1.215 binary via `strings -a`;
occurrence counts given. **Note:** these appear as bare identifiers, not quoted JSON keys —
the settings object is destructured in minified code, so quoted-string searches return zero.
That is an artifact of minification, not evidence of absence.

### 2.1 Top-level `sandbox.*`

| Key | Type | Refs | Default | Semantics |
|---|---|---|---|---|
| `enabled` | boolean | — | `false` | Master switch. Enables the sandbox for Bash commands. |
| `autoAllowBashIfSandboxed` | boolean | 7 | — | **Auto-allow mode.** Sandboxed commands run without a permission prompt. See §4.1 for what still prompts. |
| `allowUnsandboxedCommands` | boolean | 5 | `true` | When `false` (**"Strict sandbox mode"** in `/sandbox`), the `dangerouslyDisableSandbox` escape hatch is **completely ignored**; commands must run sandboxed or be in `excludedCommands`. |
| `excludedCommands` | string[] | 6 | `[]` | Commands that run **outside** the sandbox entirely. Concat+dedupe across scopes; **no managed-only lockdown exists** (§6.2). |
| `failIfUnavailable` | boolean | 10 | `false` | When `true`, a missing dependency or unsupported platform **blocks Claude Code from starting** instead of warning and falling back to unsandboxed. |
| `enabledPlatforms` | string[] | 5 | — | Restricts which platforms the sandbox activates on. |
| `allowAppleEvents` | boolean | 6 | `false` | **macOS only.** Lifts the Apple Events block so `open`/`osascript` work. **Removes code-execution isolation** (§7.4). Honored **only from user, managed, or CLI settings — project settings are ignored for this key.** |
| `enableWeakerNetworkIsolation` | boolean | 6 | `false` | For MITM proxies with a custom CA. Weakens network isolation. |
| `enableWeakerNestedSandbox` | boolean | 5 | `false` | Bind-mounts the container's existing `/proc` instead of a fresh one, so bubblewrap works in unprivileged containers. **Considerably weakens security**; only use when an outer container already provides the boundary. |
| `bwrapPath` | string | 7 | — | Explicit path to the `bwrap` binary. |
| `socatPath` | string | 7 | — | Explicit path to the `socat` binary. |
| `ignoreViolations` | — | 5 | — | Suppresses sandbox violation reporting. **Undocumented in the public docs**; schema-only. |
| `ripgrep` | object | — | — | ripgrep-specific sandbox configuration. **Undocumented**; schema-only. |
| `network` | object | — | — | §2.2 |
| `filesystem` | object | — | — | §2.3 |
| `credentials` | object | 11 | — | §2.4 |

### 2.2 `sandbox.network.*`

| Key | Type | Refs | Semantics |
|---|---|---|---|
| `allowedDomains` | string[] | — | Pre-allowed domains. **No domains are pre-allowed by default.** `WebFetch` allow rules also pre-allow domains. |
| `deniedDomains` | string[] | — | Blocks specific domains even when a broader `allowedDomains` wildcard would permit them. |
| `allowManagedDomainsOnly` | boolean | 16 | **Managed-only.** Only managed `allowedDomains` and managed `WebFetch(domain:…)` rules honored. Non-allowed domains are **blocked automatically instead of prompting**. Denied domains still merge from all sources. |
| `allowUnixSockets` | string[] | 7 | Specific Unix domain sockets to permit. **Privilege-escalation risk** (§7.2). |
| `allowAllUnixSockets` | boolean | 8 | Permit all Unix sockets. Effectively disables that isolation layer. |
| `allowLocalBinding` | boolean | 6 | Permit binding local ports inside the sandbox. |
| `allowMachLookup` | boolean | 6 | **macOS only.** Permit Mach service lookups. Schema-only; undocumented publicly. |
| `httpProxyPort` | number | 9 | Point at a custom HTTP proxy for TLS inspection / logging (§6.3). |
| `socksProxyPort` | number | 8 | Custom SOCKS proxy port. |
| `tlsTerminate` | object | 19 | **2.1.199+, experimental.** Makes the built-in proxy terminate TLS itself. **Required for `mask` credentials** (§2.4). Does **not** add content filtering. |

### 2.3 `sandbox.filesystem.*`

| Key | Type | Refs | Semantics |
|---|---|---|---|
| `allowWrite` | string[] | 13 | Grants write access outside the working directory. |
| `denyWrite` | string[] | 16 | Blocks writes to specific paths. |
| `allowRead` | string[] | 8 | Re-allows reads inside a `denyRead` region. |
| `denyRead` | string[] | 18 | Blocks reads of specific paths. |
| `allowManagedReadPathsOnly` | boolean | 4 | **Managed-only.** Only managed `allowRead` honored. `denyRead` still merges. |

**Defaults:**

- **Write:** the current working directory and its subdirectories, **plus the session temp
  directory** (`$TMPDIR`). Everything else blocked, including `~/.bashrc` and `/bin/`.
- **Read:** **the entire computer**, minus a small denied set. This default **still allows
  reading `~/.aws/credentials` and `~/.ssh/`.** Use `credentials` or `denyRead` to close it.
- **Git worktrees:** when cwd is a linked worktree, writes to the main repo's shared `.git`
  directory are allowed so `git commit` can update refs and the index. Writes to `hooks/` and
  `config` inside it remain **denied**.

> **The read default is the biggest surprise in this surface and ccstack must lead with it.**
> A user who enables the sandbox reasonably assumes their secrets are protected. They are not.
> Filesystem *write* isolation is on by default; *read* isolation is essentially off.

#### Path prefixes — different from permission rules

| Prefix | Resolves to | Example |
|---|---|---|
| `/` | **Absolute** from filesystem root | `/tmp/build` → `/tmp/build` |
| `~/` | Home directory | `~/.kube` → `$HOME/.kube` |
| `./` or bare | Project root **for project settings**; `~/.claude` **for user settings** | `./output` in `.claude/settings.json` → `<project-root>/output` |

> **This syntax is NOT the same as `Read`/`Edit` permission rules**, which use `//path` for
> absolute and `/path` for settings-source-relative (`settings.md` §4.3). In sandbox paths,
> `/tmp/build` **is** absolute. **ccstack must render these with different validators and must
> never share a path-input component between the two surfaces.** Getting this backwards
> silently relocates a security boundary.

The relative-path source-dependence is a live footgun: `"allowRead": ["."]` means the project
root in `.claude/settings.json` but `~/.claude` in `~/.claude/settings.json`. **ccstack must
show the resolved absolute path next to every sandbox path entry**, computed from that entry's
source file.

#### Read-rule overlap: more specific wins

| Rules | Result |
|---|---|
| `denyRead: ["~/"]` + `allowRead: ["~/projects"]` | `~/projects` readable, rest of home blocked — the narrower allow re-opens part of the denied region |
| `allowRead: ["~/"]` + `denyRead: ["~/.env"]` | `~/.env` blocked, rest of home readable — **an exact deny holds inside a wider allow**, so a broad allow can't silently re-expose a secret |

### 2.4 `sandbox.credentials.*` — **2.1.187+**

Declares credential files and env vars to protect from sandboxed commands. Kept separate from
general filesystem rules so credential policy is greppable in one place.

| Key | Type | Refs | Semantics |
|---|---|---|---|
| `files` | array of `{path, mode}` | — | `mode` may **only** be `"deny"`. Denies reads inside the sandbox — same restriction as `filesystem.denyRead`. |
| `envVars` | array of `{name, mode, injectHosts?}` | — | `mode` is `"deny"` or `"mask"`. |
| `allowPlaintextInject` | boolean | 8 | Controls plaintext credential injection. Ignored from project/local settings (§2.4.2). |
| *(entry)* `injectHosts` | string[] | 3 | For `mask`: hosts where the real value is substituted. Each entry **must itself be covered by `network.allowedDomains`**. |

```jsonc
{ "sandbox": { "enabled": true, "credentials": {
    "files":   [ { "path": "~/.aws/credentials", "mode": "deny" },
                 { "path": "~/.ssh",             "mode": "deny" } ],
    "envVars": [ { "name": "GITHUB_TOKEN", "mode": "deny" },
                 { "name": "NPM_TOKEN",    "mode": "deny" } ] } } }
```

**`deny` semantics:** file paths denied for reads; env vars **unset before each sandboxed
command runs**.

**There is no built-in credential deny list.** Only what you list is restricted. This setting
affects **sandboxed Bash commands only**. To strip Anthropic and cloud credentials from *all*
subprocesses regardless of sandboxing, set `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`.

#### 2.4.1 `mask` mode — **2.1.199+**

`deny` removes a variable entirely, which breaks tools that need it (`gh`, `npm`). `mask` keeps
them working: the sandboxed command sees a **per-session sentinel**; when a request leaves the
sandbox for one of the credential's `injectHosts`, the **sandbox proxy substitutes the real
value**. The command and its logs never hold the real credential.

**`mask` requires `network.tlsTerminate`.** The proxy must see request contents to substitute.
Without it, **masking fails closed**: the command still sees only the sentinel, the sentinel
reaches the server unchanged, and authentication fails. Claude Code reports this
misconfiguration at startup.

An `envVars` entry with **no `injectHosts`** is substituted on requests to **every host in
`network.allowedDomains`**.

#### 2.4.2 Trust asymmetry — deny narrows, mask authorizes

`mask` authorizes the proxy to send your **real credential** to listed hosts. It is therefore
honored **only from settings you or your administrator control**: user settings, managed
settings, and `--settings`. **`mask` entries, `network.tlsTerminate`, and
`credentials.allowPlaintextInject` in a repository's `.claude/settings.json` or
`.claude/settings.local.json` are ignored.**

By contrast, a `deny` entry **only ever narrows access**, so **any scope may add one, and no
scope can remove one another scope added.**

When the same variable is listed `deny` in any scope, **`deny` wins**.

> **This is the cleanest security model in the entire configuration surface**, and ccstack
> should mirror its shape in the UI: restrictive entries editable from anywhere, permissive
> entries clearly marked "user/managed scope only." It is also a rule ccstack must *enforce* —
> writing a `mask` entry into project scope produces a silently-inert config (§8.3).

---

## 3. Merge semantics — deep-merge, VERIFIED

**`merge-semantics-tests.md` §5** tested this behaviorally (the sandbox is not exposed in any
debug or doctor output, so `sandbox.enabled` was tested via its observable consequence):

| Tier | `sandbox` |
|---|---|
| user | `{"enabled": true, "network": {"allowedDomains": ["user.example.com"], "allowLocalBinding": true}}` |
| project | `{"network": {"allowedDomains": ["proj.example.com"]}}` — **no `enabled` key** |

Result of `touch /tmp/sandbox-probe-XYZ`: `Operation not permitted` → `WRITE_BLOCKED`, file
absent. **The user tier's `enabled: true` survived a partial `sandbox` object at a higher
tier.** Negative control (user flipped to `enabled: false`, project unchanged): `WROTE_OK`, file
present. Two-sided, so this is a real result.

**Confidence: High** (was Low).

| Sub-key class | Merge |
|---|---|
| Scalars (`enabled`, `failIfUnavailable`, `autoAllowBashIfSandboxed`, …) | Highest tier that defines it wins |
| Nested objects (`network`, `filesystem`, `credentials`) | **Deep-merge**, per key |
| Arrays (`allowWrite`, `denyRead`, `allowedDomains`, `excludedCommands`, …) | **Concat + dedupe across every scope** — documented: *"paths from every scope are combined, not replaced"* |
| `credentials.files` / `.envVars` `deny` entries | Merged from every scope; no scope can remove another's |

**The array-merge rule is the security-relevant half.** Boolean keys behave as an admin expects
— a managed `enabled: true` cannot be flipped by a developer. Array keys do **not**: *"a
developer can append entries that widen the policy."* That is what the `allowManaged*Only` locks
exist to close (§6.2).

### 3.1 Permission rules feed into the sandbox

*"Paths from both `sandbox.filesystem` settings and permission rules are merged together into
the final sandbox configuration."*

| Rule | Sandbox effect |
|---|---|
| `Edit` **allow** rules | Grant write access, **the same way `sandbox.filesystem.allowWrite` does** |
| `Read` / `Edit` **deny** rules | Block subprocess access to those paths |
| `WebFetch` **allow** rules | Pre-allow domains |
| `WebFetch` **deny** rules | Block domains |

> **This is a cross-surface coupling ccstack must render, and it is easy to miss.** An `Edit`
> allow rule silently widens the *sandbox* filesystem boundary. A user editing permissions is
> also editing the sandbox. The sandbox view must show permission-derived entries, attributed
> as such — otherwise a "why can this command write there?" question is unanswerable from the
> UI.

---

## 4. Interaction with permissions and permission modes

### 4.1 The two sandbox modes

**Auto-allow mode** (`autoAllowBashIfSandboxed: true`): sandboxed Bash commands run **without a
permission prompt**. Commands that cannot be sandboxed fall back to the regular permission flow.

Even in auto-allow, these still apply:

- Explicit **`deny` rules** — always respected
- `rm`/`rmdir` targeting `/`, home, or critical system paths — still prompt
- **Content-scoped `ask` rules** like `Bash(git push *)` — still force a prompt
- A **bare `Bash` ask rule** (or `Bash(*)`) is **skipped** for sandboxed commands; it still
  applies to commands that fall back. **2.1.212+**: in **plan mode** the rule is **not** skipped
  — it prompts for sandboxed commands too, including read-only ones. Before 2.1.212 the skip
  applied in plan mode as well.

**Regular permissions mode**: all Bash commands go through the normal flow even when sandboxed.

**In both modes the filesystem and network restrictions are identical.** The only difference is
whether sandboxed commands are auto-approved.

### 4.2 The sandbox is not a permission mode

|  | Controls | What replaces the prompt |
|---|---|---|
| `/sandbox` auto-allow | What a Bash command can **access once it runs** | The sandbox boundary itself |
| `auto` mode | **Whether** each tool call runs | A classifier that reviews actions |
| `--dangerously-skip-permissions` | Whether each tool call runs | **Nothing** — protected-path checks also skipped |

**Auto-allow and auto mode are independent and combine.** Auto-allow approves Bash because the
boundary contains it; auto mode uses a classifier. Auto-allow *"works independently of your
permission mode setting, with one exception: plan mode."*

**Plan mode, 2.1.212+:** only [read-only commands] run without prompting; any other Bash command
prompts **even with auto-allow enabled**. Before 2.1.212, auto-allow ran sandboxed commands
without a prompt in plan mode too.

**Sandbox network access requests route through the auto-mode classifier** rather than being
allowed by default. As of **2.1.198** the classifier caches its verdict per host+port: an allow
is reused until new content enters the conversation; in the interactive CLI a deny is dropped at
turn end; in headless/SDK runs there is no turn boundary so **a deny is reused for the rest of
the run**. Changing permission mode or rules **drops all cached verdicts**.

### 4.3 `dangerouslyDisableSandbox` — the escape hatch

When a command fails because of sandbox restrictions, Claude may **retry it with the
`dangerouslyDisableSandbox` parameter** (29 binary refs). The retry runs outside the sandbox and
goes through the regular permission flow — a prompt in default mode; the classifier in auto
mode.

To be prompted on **every** unsandboxed retry even in auto mode, add an ask rule:

```json
{ "permissions": { "ask": ["Bash(dangerouslyDisableSandbox:true)"] } }
```

This is a `Tool(param:value)` rule (`settings.md` §4.3) and is the documented way to keep a human
checkpoint on sandbox escapes. **ccstack should offer this as a one-click hardening action** —
it is additive, restrictive-only, and cannot break anything.

To remove the hatch entirely, set `allowUnsandboxedCommands: false`.

### 4.4 `$TMPDIR` diverges

Claude Code sets `$TMPDIR` to the session temp directory for **sandboxed** commands.
**Unsandboxed commands inherit the shell's `$TMPDIR` unchanged.** So sandboxed and unsandboxed
commands resolve `$TMPDIR` to **different directories**. To pass temp files between them, write
under the working directory instead. A genuinely confusing failure mode worth surfacing in
ccstack's help text.

---

## 5. Settings-file self-protection

**The sandbox automatically denies write access to Claude Code's `settings.json` files at every
scope and to the managed settings directory**, so a sandboxed command cannot modify its own
policy. This is not configurable and not something the user opts into.

**2.1.210+**: the deny rules **resolve symlinks**. When a symlink appears at a protected settings
path after startup, the sandbox adds its **target** to the deny list for the next command, so a
linked settings file cannot be edited through the link.

> **Consequence for ccstack.** If ccstack ever runs its own writes through a sandboxed Claude
> Code Bash call, **those writes will fail**. ccstack must do its file I/O directly from its own
> process. This is already the architecture (`settings.md` §8) — recorded here because the
> failure would be confusing and look like a permissions bug.

---

## 6. Organizational configuration

### 6.1 The enforcement baseline

```json
{ "sandbox": { "enabled": true, "failIfUnavailable": true, "allowUnsandboxedCommands": false } }
```

- `failIfUnavailable` — a missing dependency **blocks startup** instead of falling back
- `allowUnsandboxedCommands: false` — the escape hatch is ignored

Docs recommend adding `excludedCommands` for approved tools needing no isolation, and
`sandbox.credentials` entries for `~/.aws`, `~/.ssh`, and secret env vars **since the default
read policy still allows them** (§2.3).

The sandbox does not run on native Windows, so a mixed fleet must scope this to macOS/Linux or
require WSL2.

### 6.2 What admins can and cannot lock

| Key class | Lockable? |
|---|---|
| Booleans (`enabled`, `failIfUnavailable`) | **Yes** — the managed value is used and local values ignored |
| `filesystem.allowRead` | **Yes** — via `allowManagedReadPathsOnly` |
| `network.allowedDomains` | **Yes** — via `allowManagedDomainsOnly` |
| `filesystem.allowWrite` | **No managed-only lock exists** |
| **`excludedCommands`** | **No lock exists.** *"a developer can always append entries that run additional commands outside the sandbox. Keep the managed list narrow."* |

> **`excludedCommands` is the widest un-lockable hole in the managed sandbox surface.** Any
> entry a developer appends runs entirely outside the boundary. **ccstack must render
> `excludedCommands` with the same visual weight as a `deny` removal**, and its diff view must
> never let an addition here pass as a routine change.

### 6.3 Custom proxy

```json
{ "sandbox": { "network": { "httpProxyPort": 8080, "socksProxyPort": 8081 } } }
```

For orgs needing TLS decryption/inspection, custom filtering, request logging, or SIEM
integration. Pair with `enableWeakerNetworkIsolation: true` if using a MITM proxy with a custom
CA on macOS (§7.5).

---

## 7. Security limitations — the honest section

The docs are unusually candid here and ccstack should not soften any of it.

### 7.1 Network filtering does not inspect TLS

The built-in proxy enforces the allowlist from the **client-supplied hostname** and by default
**does not terminate or inspect TLS**. `network.tlsTerminate` terminates TLS for `mask`
substitution but **adds no content filtering**.

> **Docs verbatim:** *"Allowing broad domains such as `github.com` can create paths for data
> exfiltration. Because the proxy makes its allow decision from the client-supplied hostname
> without inspecting TLS, code running inside the sandbox can potentially use domain fronting or
> similar techniques to reach hosts outside the allowlist."*

**ccstack must warn on broad `allowedDomains` entries** — specifically any bare apex or `*.`
wildcard over a large host (`github.com`, `*.amazonaws.com`, `*.googleapis.com`).

### 7.2 Unix sockets can escalate privilege

*"allowing access to `/var/run/docker.sock` effectively grants access to the host system through
the Docker socket."* **ccstack must treat any `allowUnixSockets` entry as high-risk** and
`allowAllUnixSockets: true` as equivalent to disabling that isolation layer.

### 7.3 Broad write permissions escalate

Writes to directories containing `$PATH` executables, system config directories, or shell rc
files (`.bashrc`, `.zshrc`) lead to **code execution in a different security context** when
another user or system process reads them.

### 7.4 `allowAppleEvents` removes code-execution isolation

**macOS only.** Enabling it means sandboxed commands *"can launch other applications unsandboxed
with no user prompt, and can send AppleScript commands to running applications"* (subject to
macOS TCC consent). Honored **only** from user, managed, or CLI settings — project settings
cannot enable it.

**This machine is macOS.** ccstack must present `allowAppleEvents` as a **destructive toggle**
with an explicit confirmation, never a plain switch. The documented alternative — adding the
specific command to `excludedCommands` — should be offered first.

### 7.5 `enableWeakerNestedSandbox` and `enableWeakerNetworkIsolation`

Both named "weaker" by Anthropic. `enableWeakerNestedSandbox` *"considerably weakens security and
should only be used when additional isolation is otherwise enforced."* Treat both as destructive
toggles.

### 7.6 What the sandbox does not cover

| Surface | Boundary |
|---|---|
| Read / Edit / Write tools | Permission system only — **not sandboxed** |
| Computer use | Runs on the **actual desktop**; per-app prompts only |
| Environment variables | Sandboxed commands **inherit the parent environment by default, including credentials.** Use `sandbox.credentials` or `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` |
| Subagents | Same process, **same sandbox config** as the parent |

### 7.7 The symmetry warning

> **Docs verbatim:** *"Effective sandboxing requires both filesystem and network isolation.
> Without network isolation, a compromised agent could exfiltrate sensitive files like SSH keys.
> Without filesystem isolation, a compromised agent could backdoor system resources to gain
> network access. When you widen the defaults, check that an `allowWrite` path, a broad
> `allowedDomains` entry, or an `excludedCommands` exception does not undo a restriction on the
> other side."*

**ccstack should implement this as an actual cross-check**, not just copy. A concrete
day-one lint: *`allowRead`/`denyRead` protects `~/.ssh`, but `allowedDomains` includes a broad
wildcard* → the read protection is doing less than it appears.

---

## 8. Live state and ccstack read/write guidance

### 8.1 Live state on this machine

**No `sandbox` key exists in `~/.claude/settings.json`.** None of the 13 project settings files
under `~/code/projects/*/.claude/` contains one either. **The sandbox is entirely unconfigured
on this machine** — meaning disabled, since `enabled` defaults to `false`.

This is worth stating plainly because it shapes the build: ccstack's sandbox screen will render
**empty** on the owner's own machine on day one. There is no local corpus to dogfood against.
Every sandbox UI state must be exercised against synthetic fixtures, and the empty state is the
one the owner will actually see first — it deserves real design attention rather than a
placeholder.

It also means the sandbox screen is ccstack's clearest **opportunity** surface rather than an
audit surface: the honest framing is *"not enabled — here's what enabling would do."*

### 8.2 What ccstack should EXPOSE

Safe to present and edit, with a diff and confirmation:

| Key | Note |
|---|---|
| `enabled` | The headline toggle |
| `autoAllowBashIfSandboxed` | Explain it is not a permission mode |
| `filesystem.denyRead` / `denyWrite` | **Restrictive-only — the safest edits in this surface** |
| `credentials.files` / `.envVars` with `mode: "deny"` | Restrictive-only; any scope may add |
| `network.deniedDomains` | Restrictive-only |
| `permissions.ask: ["Bash(dangerouslyDisableSandbox:true)"]` | One-click hardening (§4.3) |

Editable but **must carry an explicit widening warning**:

`filesystem.allowWrite`, `filesystem.allowRead`, `network.allowedDomains`, `excludedCommands`,
`network.allowUnixSockets`, `allowUnsandboxedCommands: true`.

**Destructive toggles** — separate confirmation naming the consequence:

`allowAppleEvents`, `allowAllUnixSockets`, `enableWeakerNestedSandbox`,
`enableWeakerNetworkIsolation`.

### 8.3 What ccstack must treat as READ-ONLY or refuse

| # | Rule | Why |
|---|---|---|
| 1 | **Never write any `sandbox` key into a managed settings path.** | Policy surface; see `managed-policy.md` §5. |
| 2 | **Never write `mask` credential entries, `network.tlsTerminate`, or `allowPlaintextInject` into project or local scope.** Offer user scope instead. | §2.4.2 — silently ignored there. Writing them creates a config the user believes is active and is not. |
| 3 | **Never write `allowAppleEvents` into project scope.** | §7.4 — ignored from project settings. |
| 4 | **Never remove a `credentials` `deny` entry, a `denyRead`, or a `denyWrite` as a side effect** of reformatting, dedup, or scope-move. | These are the only restrictive primitives here, and no scope can remove another's. |
| 5 | **Never enable `mask` without verifying `network.tlsTerminate` is set** and every `injectHosts` entry is covered by `allowedDomains`. Block the save and explain. | §2.4.1 — otherwise masking fails closed and auth silently breaks. |
| 6 | **Never share a path-input component with `Read`/`Edit` permission rules.** | §2.3 — the prefix conventions are different and inverted. |
| 7 | **Never present the merged view without per-entry provenance and resolved absolute paths.** | §2.3 — a bare `.` means different directories in different files. |
| 8 | **Never describe the sandbox as protecting secrets by default.** | §2.3 — reads of `~/.ssh` and `~/.aws/credentials` are allowed by default. |
| 9 | **Never claim a `sandbox` change is verified working.** | No debug/doctor output exposes sandbox config (§9); ccstack has no oracle. |

### 8.4 Computing the merged view

Deep-merge is now proven (§3), so:

```
sandbox_effective =
    deep_merge(managed, cli, local, project, user)     # scalars: highest tier wins
  + concat_dedupe(all array keys across all scopes)     # allowWrite, denyRead, allowedDomains, excludedCommands, …
  + Edit-allow  rules  → filesystem.allowWrite          # §3.1
  + Read/Edit-deny rules → filesystem.denyRead/denyWrite
  + WebFetch allow/deny → network.allowedDomains/deniedDomains
  - non-managed allowRead      if allowManagedReadPathsOnly
  - non-managed allowedDomains if allowManagedDomainsOnly
  - project-scope mask / tlsTerminate / allowPlaintextInject / allowAppleEvents  # always dropped
```

The last line is the one implementations get wrong: those keys are **silently dropped** from
project scope, so a naive deep-merge over-reports the effective config.

---

## 9. Could NOT verify

| Claim | Status |
|---|---|
| Every `sandbox` sub-key's runtime effect | **Documentation + binary-identifier only.** Only `sandbox.enabled` was behaviorally tested (`merge-semantics-tests.md` §5). Enabling network isolation, credential masking, or Apple Events in a test would alter security posture on a live machine and was **deliberately not attempted**. |
| Linux/WSL2 behavior of any kind | **Untestable here.** This machine is macOS; `bwrap`, `socat`, and the seccomp filter paths were never exercised. All Linux claims are documentation. |
| `ignoreViolations`, `ripgrep`, `network.allowMachLookup` | **Schema/binary-only.** Present as identifiers; **no public documentation found.** ccstack should render them as advanced/unknown and preserve them byte-faithfully rather than offering an editor. |
| `enabledPlatforms` accepted values | **Not documented.** Present in the binary (5 refs); the value enum was not located. |
| Exact default of `allowUnsandboxedCommands` | Inferred `true` from *"You can disable this escape hatch by setting `allowUnsandboxedCommands: false`"*. **Not explicitly stated.** Confidence: Medium. |
| Whether a mid-session `sandbox` edit re-applies to the next Bash call | **Unverified.** Settings are watched live (`merge-semantics-tests.md` §6) but re-derivation by the sandbox layer specifically was not tested. **UI copy: "applies live."** |
| The full sandbox settings reference table from the official settings page | **Could not fetch** — the `settings.md` page exceeds the fetch limit and truncates before the sandbox section, in two separate attempts. The key inventory here is assembled from `settings.md` §3.1 (schema-derived), the sandboxing doc prose, and binary verification. **A key absent from all three could exist.** |

---

## 10. Sources

- `https://code.claude.com/docs/en/sandboxing.md` — the primary source; full page retrieved
- `https://code.claude.com/docs/en/permission-modes.md` — mode interaction, plan-mode gating
- `https://code.claude.com/docs/en/permissions.md` — managed-only locks, rule/sandbox merge
- `https://code.claude.com/docs/en/server-managed-settings.md` — managed delivery
- Binary `strings -a /Users/maverick/.local/share/claude/versions/2.1.215` — every sub-key
  identifier and its occurrence count; `seatbelt`/`bwrap`/`socat`/`seccomp` platform evidence
- `merge-semantics-tests.md` §5 — the empirical deep-merge proof
- `settings.md` §3.1 — schema key inventory; §2.5 — the superseded Low-confidence rule
- Live corpus: `~/.claude/settings.json` + 13 project settings files — **no `sandbox` key
  anywhere**

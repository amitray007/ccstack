import { describe, expect, test } from "bun:test";
import {
  computeEffectiveKey,
  computeEffectiveHooks,
  computeEffectivePermissionsAllow,
  computePluginEnablementState,
  classifyKey,
  SETTINGS_PRECEDENCE,
  type SourcedSettings,
} from "./effective-config";

/**
 * Golden fixtures for F4, matching merge-semantics-tests.md's own empirical experiments
 * directly (same shapes, same conflicting-value setup) so these tests are provably testing
 * the PINNED behaviour, not a plausible-looking guess. Per that doc's method note: assert
 * the fixture, not just the outcome — every test below asserts the SourcedSettings fixture
 * shape inline (it's the whole test body) rather than reading from a file that could drift.
 */

describe("SETTINGS_PRECEDENCE", () => {
  test("is exactly the five-tier chain from settings.md §1.1, highest first", () => {
    expect(SETTINGS_PRECEDENCE).toEqual([
      "policySettings",
      "flagSettings",
      "localSettings",
      "projectSettings",
      "userSettings",
    ]);
  });
});

describe("classifyKey", () => {
  test("permissions.allow is array-concat-dedupe", () => {
    expect(classifyKey("permissions.allow")).toBe("array-concat-dedupe");
  });
  test("permissions.additionalDirectories is array-concat-dedupe (upgraded to High)", () => {
    expect(classifyKey("permissions.additionalDirectories")).toBe("array-concat-dedupe");
  });
  test("enabledPlugins / skillOverrides / modelOverrides are open-map-deep-merge", () => {
    expect(classifyKey("enabledPlugins")).toBe("open-map-deep-merge");
    expect(classifyKey("skillOverrides")).toBe("open-map-deep-merge");
    expect(classifyKey("modelOverrides")).toBe("open-map-deep-merge");
  });
  test("sandbox is object-deep-merge (upgraded from Low to High)", () => {
    expect(classifyKey("sandbox")).toBe("object-deep-merge");
  });
  test("hooks routes to its own class", () => {
    expect(classifyKey("hooks")).toBe("hooks-union");
  });
  test("fallbackModel and unknown keys default to scalar-override", () => {
    expect(classifyKey("fallbackModel")).toBe("scalar-override");
    expect(classifyKey("someRandomFutureKey")).toBe("scalar-override");
  });
});

describe("precedence — scalar override", () => {
  test("higher-precedence tier wins outright for a plain scalar key", () => {
    const sources: SourcedSettings[] = [
      { source: "userSettings", value: { model: "claude-fable-5" } },
      { source: "projectSettings", value: { model: "opus" } },
    ];
    const result = computeEffectiveKey(sources, "model");
    expect(result.value).toBe("opus");
    expect(result.winningSource).toBe("projectSettings");
    expect(result.contributingSources).toEqual(["projectSettings", "userSettings"]);
  });

  test("policySettings beats everything even when it is the only definer", () => {
    const sources: SourcedSettings[] = [
      { source: "policySettings", value: { model: "opus" } },
      { source: "userSettings", value: { model: "claude-fable-5" } },
    ];
    expect(computeEffectiveKey(sources, "model").winningSource).toBe("policySettings");
  });
});

describe("array merge — concat + dedupe (merge-semantics-tests.md §4)", () => {
  test("additionalDirectories: all three tiers present, duplicate collapses to one", () => {
    // Mirrors the exact experiment in merge-semantics-tests.md §4.
    const sources: SourcedSettings[] = [
      { source: "userSettings", value: { permissions: { additionalDirectories: ["/tmp/dir-USER"] } } },
      { source: "projectSettings", value: { permissions: { additionalDirectories: ["/tmp/dir-PROJ"] } } },
      {
        source: "localSettings",
        value: { permissions: { additionalDirectories: ["/tmp/dir-LOCAL", "/tmp/dir-USER"] } },
      },
    ];
    const result = computeEffectiveKey(sources, "permissions.additionalDirectories");
    expect((result.value as string[]).sort()).toEqual(
      ["/tmp/dir-LOCAL", "/tmp/dir-PROJ", "/tmp/dir-USER"].sort(),
    );
    expect(result.winningSource).toBeUndefined(); // merged keys have no single "winner"
  });
});

describe("shadowing — open-map deep-merge with per-key precedence (merge-semantics-tests.md §3)", () => {
  test("skillOverrides: contributions from all three tiers survive; conflicts resolve per-key", () => {
    // Mirrors merge-semantics-tests.md §3.1 exactly: user/project/local each hide a different
    // skill, and project + user conflict on skShared.
    const sources: SourcedSettings[] = [
      { source: "userSettings", value: { skillOverrides: { skA: "off", skShared: "off" } } },
      { source: "projectSettings", value: { skillOverrides: { skB: "off", skShared: "on" } } },
      { source: "localSettings", value: { skillOverrides: { skC: "off" } } },
    ];
    const result = computeEffectiveKey(sources, "skillOverrides");
    expect(result.value).toEqual({
      skA: "off",
      skB: "off",
      skC: "off",
      skShared: "on", // projectSettings (higher precedence than userSettings) wins the conflict
    });
  });

  test("enabledPlugins: a higher-precedence tier's false wins per-key (merge-semantics-tests.md §3.3)", () => {
    const sources: SourcedSettings[] = [
      { source: "userSettings", value: { enabledPlugins: { "plugUSER@lab": true } } },
      {
        source: "projectSettings",
        value: { enabledPlugins: { "plugPROJ@lab": true, "plugUSER@lab": false } },
      },
    ];
    const result = computeEffectiveKey(sources, "enabledPlugins");
    expect(result.value).toEqual({ "plugPROJ@lab": true, "plugUSER@lab": false });
  });
});

describe("tri-state enabledPlugins convenience view", () => {
  const sources: SourcedSettings[] = [
    { source: "userSettings", value: { enabledPlugins: { "a@m": true, "b@m": false } } },
  ];

  test("true -> enabled", () => {
    expect(computePluginEnablementState(sources, "a@m")).toBe("enabled");
  });
  test("false -> disabled (NOT the same as absent)", () => {
    expect(computePluginEnablementState(sources, "b@m")).toBe("disabled");
  });
  test("absent -> no-opinion", () => {
    expect(computePluginEnablementState(sources, "c@m")).toBe("no-opinion");
  });
});

describe("sandbox.* deep-merge (merge-semantics-tests.md §5, upgraded Low -> High)", () => {
  test("a partial override at a higher tier does not erase the lower tier's other keys", () => {
    // Mirrors merge-semantics-tests.md §5 exactly: user sets enabled+network.allowedDomains+
    // allowLocalBinding; project sets ONLY network.allowedDomains. Deep-merge means user's
    // `enabled: true` and `allowLocalBinding` must survive project's partial override.
    const sources: SourcedSettings[] = [
      {
        source: "userSettings",
        value: {
          sandbox: {
            enabled: true,
            network: { allowedDomains: ["user.example.com"], allowLocalBinding: true },
          },
        },
      },
      {
        source: "projectSettings",
        value: { sandbox: { network: { allowedDomains: ["proj.example.com"] } } },
      },
    ];
    const result = computeEffectiveKey(sources, "sandbox");
    const value = result.value as { enabled: boolean; network: { allowedDomains: string[]; allowLocalBinding: boolean } };
    expect(value.enabled).toBe(true); // survived from userSettings — proves deep-merge, not replace
    expect(value.network.allowLocalBinding).toBe(true);
    expect(value.network.allowedDomains).toEqual(["proj.example.com"]); // project's override wins the leaf
  });
});

describe("hooks — union across scopes with composite dedup key INCLUDING `if` (merge-semantics-tests.md §2)", () => {
  test("union: all three tiers fire, byte-identical duplicate collapses to one", () => {
    const sources: SourcedSettings[] = [
      {
        source: "userSettings",
        value: {
          hooks: {
            PreToolUse: [
              { matcher: "Bash", hooks: [{ type: "command", command: "echo USER_HOOK" }] },
            ],
          },
        },
      },
      {
        source: "projectSettings",
        value: {
          hooks: {
            PreToolUse: [
              { matcher: "Bash", hooks: [{ type: "command", command: "echo PROJ_HOOK" }] },
            ],
          },
        },
      },
      {
        source: "localSettings",
        value: {
          hooks: {
            PreToolUse: [
              { matcher: "Bash", hooks: [{ type: "command", command: "echo LOCAL_HOOK" }] },
              // exact duplicate of userSettings's hook — must collapse to one
              { matcher: "Bash", hooks: [{ type: "command", command: "echo USER_HOOK" }] },
            ],
          },
        },
      },
    ];
    const effective = computeEffectiveHooks(sources, "PreToolUse");
    const commands = effective.map((h) => h.handler.command).sort();
    expect(commands).toEqual(["echo LOCAL_HOOK", "echo PROJ_HOOK", "echo USER_HOOK"]);
  });

  test("`if` participates in the dedup key — refutes the docs' command+args-only claim", () => {
    // Mirrors merge-semantics-tests.md §2 Rule 1b exactly: two handlers with an IDENTICAL
    // command, one plain and one with an `if` clause, must both survive as distinct entries.
    const sources: SourcedSettings[] = [
      {
        source: "userSettings",
        value: {
          hooks: {
            PreToolUse: [
              { matcher: "Bash", hooks: [{ type: "command", command: "echo USER_HOOK" }] },
            ],
          },
        },
      },
      {
        source: "localSettings",
        value: {
          hooks: {
            PreToolUse: [
              { matcher: "Bash", hooks: [{ type: "command", command: "echo LOCAL_HOOK" }] },
              { matcher: "Bash", hooks: [{ type: "command", command: "echo USER_HOOK" }] }, // dup of user's
              {
                matcher: "Bash",
                hooks: [
                  { type: "command", command: "echo USER_HOOK", if: "Bash(echo *)" }, // same command, `if` set
                ],
              },
            ],
          },
        },
      },
    ];
    const effective = computeEffectiveHooks(sources, "PreToolUse");
    const userHookEntries = effective.filter((h) => h.handler.command === "echo USER_HOOK");
    // Must be TWO surviving USER_HOOK entries (plain + `if`-qualified) — an engine that dedupes
    // on command+args alone would wrongly collapse these to one, under-reporting by exactly
    // the class of bug merge-semantics-tests.md found in Anthropic's own security-guidance plugin.
    expect(userHookEntries).toHaveLength(2);
    expect(userHookEntries.some((h) => h.handler.if === "Bash(echo *)")).toBe(true);
    expect(userHookEntries.some((h) => h.handler.if === undefined)).toBe(true);
  });

  test("each surviving handler carries its own tier's provenance", () => {
    const sources: SourcedSettings[] = [
      {
        source: "userSettings",
        value: { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "a" }] }] } },
      },
      {
        source: "projectSettings",
        value: { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "b" }] }] } },
      },
    ];
    const effective = computeEffectiveHooks(sources, "PreToolUse");
    const bySource = Object.fromEntries(effective.map((h) => [h.handler.command, h.source]));
    expect(bySource.a).toBe("userSettings");
    expect(bySource.b).toBe("projectSettings");
  });
});

describe("R4 — auto-mode drops wildcarded allow rules (permissions.md §3.3)", () => {
  test("a bare tool-name allow rule is dropped under auto mode, kept under every other mode", () => {
    const sources: SourcedSettings[] = [
      {
        source: "userSettings",
        value: { permissions: { allow: ["Bash(python:*)", "Bash(node:*)", "Bash"] } },
      },
    ];
    const autoView = computeEffectivePermissionsAllow(sources, "auto");
    expect(autoView.allow).toEqual([]); // ALL three are wildcarded forms in this fixture
    expect(autoView.droppedByMode.sort()).toEqual(["Bash", "Bash(node:*)", "Bash(python:*)"].sort());

    const defaultView = computeEffectivePermissionsAllow(sources, "default");
    expect(defaultView.droppedByMode).toEqual([]);
    expect(defaultView.allow.sort()).toEqual(["Bash", "Bash(node:*)", "Bash(python:*)"].sort());
  });

  test("a scoped (non-wildcarded) rule survives auto mode", () => {
    const sources: SourcedSettings[] = [
      { source: "userSettings", value: { permissions: { allow: ["Bash(git add:*)"] } } },
    ];
    const autoView = computeEffectivePermissionsAllow(sources, "auto");
    expect(autoView.allow).toEqual(["Bash(git add:*)"]);
    expect(autoView.droppedByMode).toEqual([]);
  });

  test("the SAME settings produce a DIFFERENT effective view depending on mode (R4's whole point)", () => {
    const sources: SourcedSettings[] = [
      { source: "userSettings", value: { permissions: { allow: ["Bash(python:*)"] } } },
    ];
    const auto = computeEffectivePermissionsAllow(sources, "auto");
    const manual = computeEffectivePermissionsAllow(sources, "default");
    expect(auto.allow).not.toEqual(manual.allow);
  });
});

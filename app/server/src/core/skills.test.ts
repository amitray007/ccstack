import { describe, expect, test } from "bun:test";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { listSkills, readSkillFrontmatter, computeEffectiveSkillOverride } from "./skills";
import { buildSettingsSources } from "./settings-sources";
import type { InstalledPluginEntry } from "./skills";

/**
 * R1u golden-fixture test — mirrors scanner.test.ts's structure and method (assert the
 * fixture, not just the outcome, per merge-semantics-tests.md §2's method note). Covers:
 *   - personal + project skill discovery, with correct scope/source
 *   - a symlinked skill (already present in the golden tree from F3)
 *   - a skill with unknown frontmatter keys (quirky-skill, added for this unit)
 *   - plugin skill discovery via an installed_plugins.json-shaped entry
 *   - skillOverrides effective state + provenance across settings tiers
 */

const GOLDEN_DIR = resolve(import.meta.dirname, "../../../../fixtures/golden-tree");
const USER_DIR = resolve(GOLDEN_DIR, "user/.claude");
const PROJECT_DIR = resolve(GOLDEN_DIR, "project");
const PLUGIN_INSTALL_PATH = resolve(GOLDEN_DIR, "plugin-cache/demo-plugin/1.0.0");

const settingsSources = buildSettingsSources({ userDir: USER_DIR, projectDir: PROJECT_DIR });

const installedPlugins: InstalledPluginEntry[] = [
  { pluginId: "demo-plugin@demo-marketplace", installPath: PLUGIN_INSTALL_PATH },
];

describe("listSkills — golden fixture tree (R1u acceptance)", () => {
  test("settings fixture actually contains the skillOverrides entries we rely on", () => {
    const userSettings = JSON.parse(readFileSync(join(USER_DIR, "settings.json"), "utf8"));
    expect(userSettings.skillOverrides).toEqual({ "real-skill": "off", "quirky-skill": "name-only" });
    const localSettings = JSON.parse(
      readFileSync(join(PROJECT_DIR, ".claude/settings.local.json"), "utf8"),
    );
    expect(localSettings.skillOverrides).toEqual({ "real-skill": "user-invocable-only" });
  });

  const items = listSkills({
    userDir: USER_DIR,
    projectDir: PROJECT_DIR,
    installedPlugins,
    settingsSources,
  });

  test("finds personal, project, and plugin skills; skips the plugin masquerade", () => {
    const names = items.map((i) => i.invocationName).sort();
    expect(names).toContain("real-skill");
    expect(names).toContain("quirky-skill");
    expect(names).toContain("linked-skill");
    expect(names).toContain("proj-skill");
    expect(names).toContain("demo-plugin:plugin-skill");
    expect(names).not.toContain("plugin-masquerade");
  });

  test("personal skill gets source.kind personal and scope user", () => {
    const real = items.find((i) => i.invocationName === "real-skill");
    expect(real).toBeDefined();
    expect(real?.source).toEqual({ kind: "personal" });
    expect(real?.surface.scope).toBe("user");
    expect(real?.isPluginSkill).toBe(false);
  });

  test("project skill gets source.kind project with a label", () => {
    const proj = items.find((i) => i.invocationName === "proj-skill");
    expect(proj).toBeDefined();
    expect(proj?.source.kind).toBe("project");
    expect(proj?.surface.scope).toBe("project");
  });

  test("the symlinked skill (already proven live by F3) carries through the read model intact", () => {
    const linked = items.find((i) => i.invocationName === "linked-skill");
    expect(linked).toBeDefined();
    expect(linked?.surface.isSymlink).toBe(true);
    expect(linked?.surface.path).toContain("user/.claude/skills/linked-skill");
    expect(linked?.surface.realPath).toContain("symlink-target/linked-skill");
    expect(linked?.frontmatter.description).toContain("symlink");
  });

  test("a skill with unknown frontmatter keys preserves them as unmanaged, not errors", () => {
    const quirky = items.find((i) => i.invocationName === "quirky-skill");
    expect(quirky).toBeDefined();
    expect(quirky?.frontmatter.unknownKeys).toEqual({
      "preamble-tier": 2,
      triggers: ["quirky trigger one", "quirky trigger two"],
      gbrain: "dead-value",
      tools: "Read, Bash", // the documented real-world typo (skills.md §6.3) — preserved, not "fixed"
    });
    // "tools" is NOT "allowed-tools" — must not be silently applied as tool restriction.
    expect(quirky?.frontmatter.allowedTools).toBeUndefined();
  });

  test("plugin skill: correct namespacing, source, and NO override (skillOverrides doesn't reach plugins)", () => {
    const pluginSkill = items.find((i) => i.invocationName === "demo-plugin:plugin-skill");
    expect(pluginSkill).toBeDefined();
    expect(pluginSkill?.isPluginSkill).toBe(true);
    expect(pluginSkill?.surface.scope).toBe("plugin");
    expect(pluginSkill?.source).toEqual({
      kind: "plugin",
      pluginId: "demo-plugin@demo-marketplace",
      pluginName: "demo-plugin",
      marketplace: "demo-marketplace",
    });
    expect(pluginSkill?.override).toBeUndefined();
  });

  test("real-skill's effective skillOverrides state: localSettings wins over userSettings", () => {
    const real = items.find((i) => i.invocationName === "real-skill");
    expect(real?.override?.state).toBe("user-invocable-only");
    expect(real?.override?.winningSource).toBe("localSettings");
    // Both tiers that define ANY skillOverrides entry contribute to the merged map, in
    // precedence order — even though only localSettings defines THIS particular skill name.
    expect(real?.override?.contributingSources).toEqual(["localSettings", "userSettings"]);
  });

  test("quirky-skill's effective skillOverrides state: only userSettings defines it", () => {
    const quirky = items.find((i) => i.invocationName === "quirky-skill");
    expect(quirky?.override?.state).toBe("name-only");
    expect(quirky?.override?.winningSource).toBe("userSettings");
  });

  test("a skill with no skillOverrides entry anywhere defaults to 'on' with no winning source", () => {
    const proj = items.find((i) => i.invocationName === "proj-skill");
    expect(proj?.override?.state).toBe("on");
    expect(proj?.override?.winningSource).toBeUndefined();
  });

  test("real-skill's perTier detail carries EVERY present tier's own value, not just the winner", () => {
    const real = items.find((i) => i.invocationName === "real-skill");
    // localSettings defines "user-invocable-only" for real-skill and wins; userSettings
    // separately defines "off" for real-skill but is shadowed — R1u-b requires that
    // shadowed value survive in perTier rather than being discarded like the old
    // winningSource-only shape did.
    expect(real?.override?.perTier).toEqual([
      { source: "localSettings", value: "user-invocable-only", isWinner: true },
      { source: "projectSettings", value: undefined, isWinner: false },
      { source: "userSettings", value: "off", isWinner: false },
    ]);
  });

  test("proj-skill's perTier: every present tier is represented, with value undefined where unset", () => {
    const proj = items.find((i) => i.invocationName === "proj-skill");
    // localSettings, projectSettings, and userSettings are all present tiers (they exist on
    // disk in the fixture), but none defines an entry for "proj-skill" — each tier still
    // gets a row (value: undefined), so the UI can render "no override set" per scope rather
    // than omitting the scope entirely.
    expect(proj?.override?.perTier).toEqual([
      { source: "localSettings", value: undefined, isWinner: false },
      { source: "projectSettings", value: undefined, isWinner: false },
      { source: "userSettings", value: undefined, isWinner: false },
    ]);
  });

  test("quirky-skill's perTier: only userSettings defines it, and is the winner", () => {
    const quirky = items.find((i) => i.invocationName === "quirky-skill");
    expect(quirky?.override?.perTier).toEqual([
      { source: "localSettings", value: undefined, isWinner: false },
      { source: "projectSettings", value: undefined, isWinner: false },
      { source: "userSettings", value: "name-only", isWinner: true },
    ]);
  });

  test("every discovered skill is tiered EditableConfig (R2 invariant for this surface kind)", () => {
    for (const item of items) {
      expect(item.surface.tier).toBe("EditableConfig");
      expect(item.surface.kind).toBe("skill");
    }
  });
});

describe("readSkillFrontmatter — name-vs-directory divergence (skills.md §7 pitfall)", () => {
  test("flags when frontmatter name differs from the directory name", () => {
    const raw = "---\nname: open-gstack-browser\ndescription: x\n---\nbody\n";
    const fm = readSkillFrontmatter(raw, "connect-chrome");
    expect(fm.name).toBe("open-gstack-browser");
    expect(fm.nameDivergesFromDirectory).toBe(true);
  });

  test("does not flag when they match", () => {
    const raw = "---\nname: foo\ndescription: x\n---\nbody\n";
    const fm = readSkillFrontmatter(raw, "foo");
    expect(fm.nameDivergesFromDirectory).toBe(false);
  });

  test("missing frontmatter does not crash — shows valid-but-undescribed (skills.md §7)", () => {
    const fm = readSkillFrontmatter("just a body, no frontmatter\n", "some-skill");
    expect(fm.hasFrontmatter).toBe(false);
    expect(fm.name).toBeUndefined();
  });

  test("empty description falls back to the body's first paragraph", () => {
    const raw = "---\nname: x\n---\nFirst paragraph here.\n\nSecond paragraph.\n";
    const fm = readSkillFrontmatter(raw, "x");
    expect(fm.description).toBe("First paragraph here.");
  });
});

describe("computeEffectiveSkillOverride — empty settings (no skillOverrides key anywhere)", () => {
  test("defaults every skill to 'on' with empty contributingSources", () => {
    const result = computeEffectiveSkillOverride([{ source: "userSettings", value: {} }], "anything");
    expect(result.state).toBe("on");
    expect(result.winningSource).toBeUndefined();
    expect(result.contributingSources).toEqual([]);
  });

  test("still emits a perTier row for the present-but-non-defining tier", () => {
    const result = computeEffectiveSkillOverride([{ source: "userSettings", value: {} }], "anything");
    expect(result.perTier).toEqual([{ source: "userSettings", value: undefined, isWinner: false }]);
  });
});

describe("listSkills — empty surface renders as empty, not a crash", () => {
  test("a fixture dir with no skills directory yields zero skills", () => {
    const dir = mkdtempSync(join(tmpdir(), "ccstack-empty-"));
    try {
      const items = listSkills({ userDir: dir, settingsSources: [] });
      expect(items).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

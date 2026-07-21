import { describe, expect, test } from "bun:test";
import type { SkillListItem, SkillOverrideState } from "./skills-api";
import { isSkillOverrideEnabled, skillStatePresentation } from "./skill-state";

function itemWithState(state: SkillOverrideState, winningSource = "userSettings" as const): SkillListItem {
  return {
    surface: {
      tier: "EditableConfig",
      kind: "skill",
      path: "/skills/review/SKILL.md",
      realPath: "/skills/review/SKILL.md",
      isSymlink: false,
      scope: "user",
      identity: "review",
    },
    invocationName: "review",
    source: { kind: "personal" },
    frontmatter: {
      hasFrontmatter: true,
      name: "review",
      description: "Review code",
      disableModelInvocation: false,
      userInvocable: true,
      allowedTools: undefined,
      model: undefined,
      knownKeys: {},
      unknownKeys: {},
      nameDivergesFromDirectory: false,
    },
    override: {
      state,
      winningSource,
      contributingSources: ["userSettings"],
      perTier: [{ source: "userSettings", value: state, isWinner: true }],
    },
    isPluginSkill: false,
  };
}

describe("skillStatePresentation", () => {
  test("mirrors the verified four-state visibility table", () => {
    expect(skillStatePresentation(itemWithState("on"))).toMatchObject({
      claudeListing: "Name and description",
      slashMenu: "Shown",
    });
    expect(skillStatePresentation(itemWithState("name-only"))).toMatchObject({
      icon: "tag",
      claudeListing: "Name only",
      slashMenu: "Shown",
    });
    expect(skillStatePresentation(itemWithState("user-invocable-only"))).toMatchObject({
      icon: "user",
      claudeListing: "Hidden",
      slashMenu: "Shown",
    });
    expect(skillStatePresentation(itemWithState("off"))).toMatchObject({
      claudeListing: "Hidden",
      slashMenu: "Hidden",
    });
  });

  test("treats visibility-limited states as enabled for the binary row toggle", () => {
    expect(isSkillOverrideEnabled(undefined)).toBe(true);
    expect(isSkillOverrideEnabled("on")).toBe(true);
    expect(isSkillOverrideEnabled("name-only")).toBe(true);
    expect(isSkillOverrideEnabled("user-invocable-only")).toBe(true);
    expect(isSkillOverrideEnabled("off")).toBe(false);
  });

  test("distinguishes an absent override from an explicit on value", () => {
    const item = itemWithState("on");
    item.override = { ...item.override!, winningSource: undefined, perTier: [] };
    expect(skillStatePresentation(item)).toMatchObject({
      label: "Enabled by default",
      provenance: "Default — no override set",
    });
  });

  test("an untouched plugin skill explains the managed-copy fallback", () => {
    const item = itemWithState("on");
    item.isPluginSkill = true;
    item.source = {
      kind: "plugin",
      pluginId: "review@example",
      pluginName: "review-tools",
      marketplace: "example",
    };
    item.override = undefined;
    expect(skillStatePresentation(item)).toMatchObject({
      label: "Plugin default",
      rawState: "plugin-managed",
      provenance: "Plugin review-tools",
    });
  });
});

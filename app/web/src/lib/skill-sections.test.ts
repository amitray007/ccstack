import { describe, expect, test } from "bun:test";
import { buildSkillSections } from "./skill-sections";
import type { SkillListItem } from "./skills-api";

/**
 * Locks in item 5's acceptance bar: 174 real skills group into exactly 7 sections with correct
 * counts, personal first, 1-item groups collapsed by default. Uses the REAL corpus shape
 * (personal 53, marketing-skills 45, compound-engineering 39, impeccable 21, superpowers 14,
 * and two 1-skill sources) rather than a toy 9-row fixture — the standing rule from
 * skills-rework-critique.md ("the 9-row mockup has already cost two review cycles").
 */
function makeSkill(name: string, source: SkillListItem["source"]): SkillListItem {
  return {
    surface: {
      tier: "EditableConfig",
      kind: "skill",
      path: `/fake/${name}/SKILL.md`,
      realPath: `/fake/${name}/SKILL.md`,
      isSymlink: false,
      scope: source.kind === "plugin" ? "plugin" : source.kind === "project" ? "project" : "user",
      identity: name,
    },
    invocationName: name,
    source,
    frontmatter: {
      hasFrontmatter: true,
      name: undefined,
      description: undefined,
      disableModelInvocation: false,
      userInvocable: true,
      allowedTools: undefined,
      model: undefined,
      knownKeys: {},
      unknownKeys: {},
      nameDivergesFromDirectory: false,
    },
    override: undefined,
    isPluginSkill: source.kind === "plugin",
  };
}

function repeat(n: number, name: string, source: SkillListItem["source"]): SkillListItem[] {
  return Array.from({ length: n }, (_, i) => makeSkill(`${name}-${i}`, source));
}

const REAL_CORPUS: SkillListItem[] = [
  ...repeat(53, "personal", { kind: "personal" }),
  ...repeat(45, "marketing-skills", { kind: "plugin", pluginId: "marketing-skills@x", pluginName: "marketing-skills", marketplace: "x" }),
  ...repeat(39, "compound-engineering", { kind: "plugin", pluginId: "compound-engineering@x", pluginName: "compound-engineering", marketplace: "x" }),
  ...repeat(21, "impeccable", { kind: "plugin", pluginId: "impeccable@x", pluginName: "impeccable", marketplace: "x" }),
  ...repeat(14, "superpowers", { kind: "plugin", pluginId: "superpowers@x", pluginName: "superpowers", marketplace: "x" }),
  ...repeat(1, "frontend-design", { kind: "plugin", pluginId: "frontend-design@x", pluginName: "frontend-design", marketplace: "x" }),
  ...repeat(1, "claude-code-setup", { kind: "plugin", pluginId: "claude-code-setup@x", pluginName: "claude-code-setup", marketplace: "x" }),
];

describe("buildSkillSections — real corpus shape (174 skills, 7 sources)", () => {
  test("groups into exactly 7 sections", () => {
    expect(REAL_CORPUS.length).toBe(174);
    const sections = buildSkillSections(REAL_CORPUS);
    expect(sections.length).toBe(7);
  });

  test("section counts match the verified corpus exactly", () => {
    const sections = buildSkillSections(REAL_CORPUS);
    const counts = Object.fromEntries(sections.map((s) => [s.heading, s.items.length]));
    expect(counts).toEqual({
      Personal: 53,
      "marketing-skills": 45,
      "compound-engineering": 39,
      impeccable: 21,
      superpowers: 14,
      "frontend-design": 1,
      "claude-code-setup": 1,
    });
  });

  test("personal sorts first regardless of size", () => {
    const sections = buildSkillSections(REAL_CORPUS);
    expect(sections[0]!.heading).toBe("Personal");
  });

  test("remaining sections sort largest-first", () => {
    const sections = buildSkillSections(REAL_CORPUS);
    const sizes = sections.slice(1).map((s) => s.items.length);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  });

  test("1-item sections default-collapse; every other section defaults expanded", () => {
    const sections = buildSkillSections(REAL_CORPUS);
    for (const s of sections) {
      expect(s.defaultCollapsed).toBe(s.items.length === 1);
    }
  });

  test("plugin sections are flagged isPlugin; personal is not", () => {
    const sections = buildSkillSections(REAL_CORPUS);
    const personal = sections.find((s) => s.heading === "Personal")!;
    const plugin = sections.find((s) => s.heading === "superpowers")!;
    expect(personal.isPlugin).toBe(false);
    expect(plugin.isPlugin).toBe(true);
    expect(plugin.pluginName).toBe("superpowers");
  });
});

describe("buildSkillSections — project scope grouping", () => {
  test("project skills group separately from personal, keyed by project label", () => {
    const skills = [
      makeSkill("a", { kind: "personal" }),
      makeSkill("b", { kind: "project", label: "sample-workspace" }),
      makeSkill("c", { kind: "project", label: "sample-workspace" }),
    ];
    const sections = buildSkillSections(skills);
    expect(sections.length).toBe(2);
    const project = sections.find((s) => s.heading === "sample-workspace")!;
    expect(project.items.length).toBe(2);
    expect(project.isPlugin).toBe(false);
  });
});

describe("buildSkillSections — empty input", () => {
  test("zero skills yields zero sections, not a crash", () => {
    expect(buildSkillSections([])).toEqual([]);
  });
});

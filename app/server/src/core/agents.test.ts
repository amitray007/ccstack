import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { listAgents } from "./agents";

describe("agent read model", () => {
  const root = resolve(import.meta.dirname, "../../../../fixtures/golden-tree");
  const userDir = join(root, "user/.claude");
  const projectDir = join(root, "project");

  test("uses frontmatter identity and walks nested files", () => {
    const agents = listAgents({ userDir, projectDir, settingsSources: [] });
    expect(agents.map((agent) => agent.invocationName)).toEqual(["deep-agent", "proj-agent", "top-level-agent"]);
    expect(agents.find((agent) => agent.invocationName === "deep-agent")?.surface.path).toContain("nested/deep.md");
  });

  test("reports required-field validation without dropping the file", () => {
    const agents = listAgents({ userDir, settingsSources: [] });
    expect(agents.every((agent) => agent.frontmatter.missingRequired.length === 0)).toBe(true);
  });

  test("resolves Agent(name) deny rules with provenance", () => {
    const agents = listAgents({
      userDir,
      settingsSources: [{ source: "userSettings", value: { permissions: { deny: ["Agent(deep-agent)"] } } }],
    });
    const deep = agents.find((agent) => agent.invocationName === "deep-agent")!;
    expect(deep.disabled).toBe(true);
    expect(deep.denySources).toEqual(["userSettings"]);
  });

  test("marks every same-scope duplicate without guessing a winner", () => {
    const temp = mkdtempSync(join(tmpdir(), "ccstack-agent-collision-"));
    try {
      mkdirSync(join(temp, "agents", "a"), { recursive: true });
      mkdirSync(join(temp, "agents", "b"), { recursive: true });
      writeFileSync(join(temp, "agents", "a", "one.md"), "---\nname: duplicate\ndescription: First\n---\nA\n");
      writeFileSync(join(temp, "agents", "b", "two.md"), "---\nname: duplicate\ndescription: Second\n---\nB\n");
      const agents = listAgents({ userDir: temp, settingsSources: [] });
      expect(agents).toHaveLength(2);
      expect(agents.every((agent) => agent.duplicatePaths.length === 1)).toBe(true);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});

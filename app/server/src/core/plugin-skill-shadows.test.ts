import { afterEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyPluginSkillShadowPlan,
  computePluginSkillShadowPlan,
  isManagedPluginSkillShadow,
} from "./plugin-skill-shadows";

describe("plugin skill managed shadows", () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function fixture() {
    const root = mkdtempSync(join(tmpdir(), "ccstack-plugin-shadow-"));
    roots.push(root);
    const userDir = join(root, ".claude");
    const pluginRoot = join(root, "plugin-cache", "example", "1.0.0");
    const skillDir = join(pluginRoot, "skills", "review");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(
      join(skillDir, "SKILL.md"),
      "---\ndescription: Review code\n---\nRun ${CLAUDE_PLUGIN_ROOT}/tools/check.sh\n",
    );
    mkdirSync(join(pluginRoot, "tools"), { recursive: true });
    writeFileSync(join(pluginRoot, "tools", "check.sh"), "#!/bin/sh\n");
    return { root, userDir, pluginRoot, skillDir };
  }

  test("snapshots the full plugin, rewrites its root token, and removes only owned files", () => {
    const { userDir, pluginRoot, skillDir } = fixture();
    const create = computePluginSkillShadowPlan({
      userDir,
      invocationName: "example:review",
      pluginId: "example@marketplace",
      pluginRoot,
      originalSkillDir: skillDir,
      currentKind: "native",
      desiredOverridePresent: true,
    });
    expect(create.action).toBe("create");
    const changed = applyPluginSkillShadowPlan(userDir, create);
    const shadow = join(userDir, "skills", "example:review");
    expect(changed).toContain(shadow);
    expect(isManagedPluginSkillShadow(userDir, "example:review", shadow)).toBe(true);
    expect(existsSync(join(realpathSync(shadow), "SKILL.md"))).toBe(true);
    expect(readFileSync(join(realpathSync(shadow), "SKILL.md"), "utf8")).toContain(
      create.action === "create" ? create.marker.snapshotPath : "unreachable",
    );
    expect(existsSync(join(create.action === "create" ? create.marker.snapshotPath : "", "tools", "check.sh"))).toBe(true);

    if (create.action !== "create") throw new Error("unreachable");
    applyPluginSkillShadowPlan(userDir, { action: "remove", marker: create.marker });
    expect(existsSync(shadow)).toBe(false);
    expect(existsSync(create.marker.snapshotPath)).toBe(false);
    expect(existsSync(join(pluginRoot, "skills", "review", "SKILL.md"))).toBe(true);
  });

  test("refuses to overwrite an existing personal skill without a ccstack marker", () => {
    const { userDir, pluginRoot, skillDir } = fixture();
    const existing = join(userDir, "skills", "example:review");
    mkdirSync(existing, { recursive: true });
    writeFileSync(join(existing, "SKILL.md"), "personal content\n");
    const create = computePluginSkillShadowPlan({
      userDir,
      invocationName: "example:review",
      pluginId: "example@marketplace",
      pluginRoot,
      originalSkillDir: skillDir,
      currentKind: "native",
      desiredOverridePresent: true,
    });
    expect(() => applyPluginSkillShadowPlan(userDir, create)).toThrow("already exists");
    expect(readFileSync(join(existing, "SKILL.md"), "utf8")).toBe("personal content\n");
  });
});

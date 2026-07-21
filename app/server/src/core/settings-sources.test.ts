import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { buildSettingsSources } from "./settings-sources";

const GOLDEN_DIR = resolve(import.meta.dirname, "../../../../fixtures/golden-tree");
const USER_DIR = resolve(GOLDEN_DIR, "user/.claude");
const PROJECT_DIR = resolve(GOLDEN_DIR, "project");

describe("buildSettingsSources", () => {
  test("reads user, project, and local tiers from the golden fixture tree", () => {
    const sources = buildSettingsSources({ userDir: USER_DIR, projectDir: PROJECT_DIR });
    const bySource = Object.fromEntries(sources.map((s) => [s.source, s.value]));
    expect(bySource.userSettings).toBeDefined();
    expect(bySource.projectSettings).toBeDefined();
    expect(bySource.localSettings).toBeDefined();
    expect(bySource.policySettings).toBeUndefined(); // no managed-settings.json on CI
  });

  test("with no projectDir, only the user tier is present", () => {
    const sources = buildSettingsSources({ userDir: USER_DIR });
    expect(sources).toHaveLength(1);
    expect(sources[0]?.source).toBe("userSettings");
  });

  test("a nonexistent userDir yields zero sources, not a crash", () => {
    expect(buildSettingsSources({ userDir: "/nonexistent-fixture-dir" })).toEqual([]);
  });
});

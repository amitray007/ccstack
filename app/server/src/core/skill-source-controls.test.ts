import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { tolerantParseJSON } from "./jsonc-edit";
import {
  applySkillSourceControlDiff,
  computePluginEnablementDiff,
  computeSkillSourceDisableDiff,
  computeSkillSourceStateDiff,
} from "./skill-source-controls";

describe("skill source controls", () => {
  let userDir: string;
  let settingsPath: string;

  beforeEach(() => {
    userDir = mkdtempSync(join(tmpdir(), "ccstack-source-controls-"));
    settingsPath = join(userDir, "settings.json");
    writeFileSync(
      settingsPath,
      '{\n  // keep this comment\n  "theme": "dark",\n  "skillOverrides": { "existing": "name-only" }\n}\n',
    );
  });

  afterEach(() => {
    rmSync(userDir, { recursive: true, force: true });
  });

  test("bulk disable writes every unique skill name and preserves unrelated settings", () => {
    const before = readFileSync(settingsPath, "utf8");
    const diff = computeSkillSourceDisableDiff({
      target: { scope: "user", scopeDir: userDir },
      sourceName: "Personal",
      skillNames: ["review", "ship", "review"],
    });

    expect(readFileSync(settingsPath, "utf8")).toBe(before);
    const parsed = tolerantParseJSON(diff.files[0]!.after!).value as Record<string, unknown>;
    expect(parsed.theme).toBe("dark");
    expect(parsed.skillOverrides).toEqual({
      existing: "name-only",
      review: "off",
      ship: "off",
    });
    expect(diff.summary).toContain("2 skills");
  });

  test("bulk enable removes source overrides while preserving unrelated skill states", () => {
    writeFileSync(
      settingsPath,
      '{\n  "skillOverrides": { "review": "off", "ship": "name-only", "other": "off" }\n}\n',
    );
    const diff = computeSkillSourceStateDiff({
      target: { scope: "user", scopeDir: userDir },
      sourceName: "Personal",
      skillNames: ["review", "ship"],
      enabled: true,
    });
    const parsed = tolerantParseJSON(diff.files[0]!.after!).value as {
      skillOverrides: Record<string, string>;
    };
    expect(parsed.skillOverrides).toEqual({ other: "off" });
    expect(diff.summary).toContain("Enable 2 skills");
  });

  test("a narrower scope can explicitly enable skills inherited as globally off", () => {
    const diff = computeSkillSourceStateDiff({
      target: { scope: "project", scopeDir: userDir },
      sourceName: "Personal",
      skillNames: ["review", "ship"],
      enabled: true,
      enableMode: "explicit-on",
    });
    const parsed = tolerantParseJSON(diff.files[0]!.after!).value as {
      skillOverrides: Record<string, string>;
    };
    expect(parsed.skillOverrides).toMatchObject({ review: "on", ship: "on" });
  });

  test("plugin disable is one enabledPlugins write through the same dry-run/apply path", () => {
    const diff = computePluginEnablementDiff({
      target: { scope: "user", scopeDir: userDir },
      pluginId: "marketing-skills@example",
      enabled: false,
    });
    const parsed = tolerantParseJSON(diff.files[0]!.after!).value as Record<string, unknown>;
    expect(parsed.enabledPlugins).toEqual({ "marketing-skills@example": false });

    expect(applySkillSourceControlDiff(diff)).toMatchObject({ status: "applied" });
    expect(
      (tolerantParseJSON(readFileSync(settingsPath, "utf8")).value as Record<string, unknown>)
        .enabledPlugins,
    ).toEqual({ "marketing-skills@example": false });
  });
});

import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { buildSettingsSources } from "./settings-sources";
import { listCommands } from "./commands";
import type { InstalledPluginEntry } from "./skills";

const GOLDEN_DIR = resolve(import.meta.dirname, "../../../../fixtures/golden-tree");
const USER_DIR = resolve(GOLDEN_DIR, "user/.claude");
const PROJECT_DIR = resolve(GOLDEN_DIR, "project");
const PLUGIN_INSTALL_PATH = resolve(GOLDEN_DIR, "plugin-cache/demo-plugin/1.0.0");
const settingsSources = buildSettingsSources({ userDir: USER_DIR, projectDir: PROJECT_DIR });
const installedPlugins: InstalledPluginEntry[] = [
  { pluginId: "demo-plugin@demo-marketplace", installPath: PLUGIN_INSTALL_PATH },
];

describe("command read model", () => {
  const items = listCommands({
    userDir: USER_DIR,
    projectDir: PROJECT_DIR,
    installedPlugins,
    settingsSources,
  });

  test("walks nested command folders recursively and derives colon names", () => {
    expect(items.map((item) => item.invocationName)).toContain("dev:pr-sweep");
  });

  test("treats fence-less commands as valid but without a listing description", () => {
    const item = items.find((command) => command.invocationName === "dev:pr-sweep");
    expect(item?.frontmatter.hasFrontmatter).toBe(false);
    expect(item?.frontmatter.description).toBeUndefined();
  });

  test("uses the shared parser without letting frontmatter name change identity", () => {
    const item = items.find((command) => command.invocationName === "legacy");
    expect(item?.frontmatter.description).toBe("A legacy slash command file.");
    expect(item?.invocationName).toBe("legacy");
  });

  test("discovers plugin command folders as namespaced read-only commands", () => {
    const item = items.find((command) => command.invocationName === "demo-plugin:review");
    expect(item?.source.kind).toBe("plugin");
    expect(item?.surface.scope).toBe("plugin");
    expect(item?.isPluginCommand).toBe(true);
    expect(item?.override).toBeUndefined();
  });

  test("resolves ordinary command state through skillOverrides", () => {
    const item = items.find((command) => command.invocationName === "legacy");
    expect(item?.override?.state).toBe("on");
  });
});

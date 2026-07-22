import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listInstalledPluginProjects } from "./installed-plugins";
import { listPlugins, pluginDisableClosure, pluginEnableClosure } from "./plugins";
import type { SourcedSettings } from "./effective-config";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-plugins-"));
  roots.push(root);
  const userDir = join(root, ".claude");
  const registry: Record<string, unknown[]> = {};

  function plugin(
    name: string,
    manifest: Record<string, unknown>,
    version = "1.0.0",
    install: { scope?: "user" | "project" | "local"; projectPath?: string } = {},
  ) {
    const id = `${name}@fixture`;
    const installPath = join(userDir, "plugins", "cache", "fixture", name, version);
    mkdirSync(join(installPath, ".claude-plugin"), { recursive: true });
    writeFileSync(join(installPath, ".claude-plugin", "plugin.json"), JSON.stringify({ name, ...manifest }));
    registry[id] = [{
      scope: install.scope ?? "user",
      installPath,
      version,
      gitCommitSha: "1234567890abcdef",
      ...(install.projectPath ? { projectPath: install.projectPath } : {}),
    }];
    return { id, installPath };
  }

  const core = plugin("core", { description: "Shared core" });
  mkdirSync(join(core.installPath, "skills", "review"), { recursive: true });
  writeFileSync(join(core.installPath, "skills", "review", "SKILL.md"), "# review\n");
  mkdirSync(join(core.installPath, "hooks"), { recursive: true });
  writeFileSync(join(core.installPath, "hooks", "hooks.json"), JSON.stringify({
    hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "true" }] }] },
  }));
  const app = plugin("app", { dependencies: ["core"], description: "App tools" });
  const bundle = plugin("bundle", { dependencies: ["app"], description: "Team bundle" }, "unknown");
  const projectDir = join(root, "projects", "alpha");
  mkdirSync(join(projectDir, ".git"), { recursive: true });
  const projectTool = plugin(
    "project-tool",
    { description: "Alpha-only tools" },
    "2.0.0",
    { scope: "project", projectPath: projectDir },
  );

  mkdirSync(join(userDir, "plugins"), { recursive: true });
  writeFileSync(join(userDir, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: registry }));
  writeFileSync(join(userDir, "plugins", "known_marketplaces.json"), JSON.stringify({ fixture: {} }));

  const sources: SourcedSettings[] = [{
    source: "userSettings",
    value: {
      enabledPlugins: {
        [core.id]: true,
        [app.id]: true,
        [bundle.id]: true,
        [projectTool.id]: true,
        "old-plugin@missing-marketplace": true,
      },
    },
  }];
  return { userDir, sources, core, app, bundle, projectTool, projectDir };
}

describe("plugin read model", () => {
  test("joins install records, enablement provenance, metadata, components, and stale keys", () => {
    const { userDir, sources, core, bundle } = fixture();
    const items = listPlugins({ userDir, settingsSources: sources });
    expect(items).toHaveLength(4);

    const coreItem = items.find((item) => item.id === core.id)!;
    expect(coreItem.effectiveEnabled).toBe(true);
    expect(coreItem.winningSource).toBe("userSettings");
    expect(coreItem.installs[0]?.scope).toBe("user");
    expect(coreItem.components.skills).toBe(1);
    expect(coreItem.components.hooks).toBe(1);
    expect(coreItem.risks).toEqual(["hooks"]);

    const bundleItem = items.find((item) => item.id === bundle.id)!;
    expect(bundleItem.versionKind).toBe("unversioned");
    expect(bundleItem.dependencies).toEqual(["app@fixture"]);

    const orphan = items.find((item) => item.id === "old-plugin@missing-marketplace")!;
    expect(orphan.installed).toBe(false);
    expect(orphan.orphanReason).toBe("unknown-marketplace");
  });

  test("computes safe transitive enable and disable order", () => {
    const { userDir, sources, core, bundle } = fixture();
    const items = listPlugins({ userDir, settingsSources: sources });
    expect(pluginDisableClosure(items, core.id)).toEqual(["bundle@fixture", "app@fixture", "core@fixture"]);
    expect(pluginEnableClosure(items, bundle.id)).toEqual({
      ordered: ["core@fixture", "app@fixture", "bundle@fixture"],
      missing: [],
    });
  });

  test("separates user installs from each exact project install", () => {
    const { userDir, sources, projectDir, projectTool } = fixture();

    const globalItems = listPlugins({ userDir, settingsSources: sources });
    expect(globalItems.some((item) => item.id === projectTool.id)).toBe(false);

    const projectItems = listPlugins({ userDir, projectDir, settingsSources: sources });
    expect(projectItems.map((item) => item.id)).toEqual([projectTool.id]);
    expect(projectItems[0]?.winningSource).toBe("userSettings");

    const otherProject = listPlugins({
      userDir,
      projectDir: join(projectDir, "other"),
      settingsSources: sources,
    });
    expect(otherProject).toEqual([]);
    expect(listInstalledPluginProjects(userDir)).toEqual([{
      dir: projectDir,
      label: "alpha",
      isGitRepository: true,
      installCount: 1,
    }]);
  });
});

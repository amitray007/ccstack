import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SourcedSettings } from "./effective-config";
import { listPluginComponents } from "./plugin-components";
import { listPlugins } from "./plugins";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-plugin-components-"));
  roots.push(root);
  const userDir = join(root, ".claude");
  const installPath = join(root, "cache", "fixture", "toolkit", "1.0.0");
  const projectPath = join(root, "projects", "alpha");
  const manifest = {
    name: "toolkit",
    commands: [
      "./components/commands",
      { name: "inline-check", content: "# Inline check" },
    ],
    agents: "./components/agents",
    hooks: {
      hooks: {
        SessionStart: [{
          matcher: "startup",
          hooks: [{ type: "command", command: "true" }],
        }],
      },
    },
    mcpServers: {
      docs: { type: "http", url: "https://example.test/mcp" },
    },
    lspServers: {
      fixture: {
        command: "fixture-lsp",
        extensionToLanguage: { ".fixture": "fixture" },
      },
    },
    channels: [{ server: "docs", displayName: "Documentation" }],
    experimental: {
      monitors: "./monitors/monitors.json",
      themes: "./appearance/themes",
    },
    outputStyles: "./appearance/styles",
  };

  mkdirSync(join(installPath, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(installPath, ".claude-plugin", "plugin.json"),
    JSON.stringify(manifest),
  );
  mkdirSync(join(installPath, "skills", "review"), { recursive: true });
  writeFileSync(join(installPath, "skills", "review", "SKILL.md"), "# Review\n");
  mkdirSync(join(installPath, "components", "commands"), { recursive: true });
  writeFileSync(join(installPath, "components", "commands", "ship.md"), "# Ship\n");
  mkdirSync(join(installPath, "components", "agents"), { recursive: true });
  writeFileSync(
    join(installPath, "components", "agents", "reviewer.md"),
    "---\nname: reviewer\ndescription: Reviews code\n---\n",
  );
  mkdirSync(join(installPath, "monitors"), { recursive: true });
  writeFileSync(
    join(installPath, "monitors", "monitors.json"),
    JSON.stringify([{
      name: "watch",
      command: "true",
      description: "Watches the project",
    }]),
  );
  mkdirSync(join(installPath, "appearance", "themes"), { recursive: true });
  writeFileSync(
    join(installPath, "appearance", "themes", "night.json"),
    JSON.stringify({ name: "Night Shift", base: "dark" }),
  );
  mkdirSync(join(installPath, "appearance", "styles"), { recursive: true });
  writeFileSync(
    join(installPath, "appearance", "styles", "brief.md"),
    "---\nname: Brief\ndescription: Concise\n---\n",
  );

  mkdirSync(join(userDir, "plugins"), { recursive: true });
  writeFileSync(
    join(userDir, "plugins", "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "toolkit@fixture": [{
          scope: "project",
          projectPath,
          installPath,
          version: "1.0.0",
        }],
      },
    }),
  );
  writeFileSync(
    join(userDir, "plugins", "known_marketplaces.json"),
    JSON.stringify({ fixture: {} }),
  );
  const settingsSources: SourcedSettings[] = [{
    source: "projectSettings",
    value: { enabledPlugins: { "toolkit@fixture": true } },
  }];
  const plugin = listPlugins({
    userDir,
    projectDir: projectPath,
    settingsSources,
  })[0]!;
  return { root, userDir, installPath, projectPath, settingsSources, plugin };
}

describe("canonical plugin component inventory", () => {
  test("uses destination readers for exact selectable components", () => {
    const { userDir, installPath, projectPath, settingsSources, plugin } = fixture();
    const inventory = listPluginComponents({
      userDir,
      projectDir: projectPath,
      settingsSources,
      plugin,
      pathEnv: "",
    });

    expect(inventory.counts).toEqual({
      skills: 1,
      commands: 2,
      agents: 1,
      hooks: 1,
      mcpServers: 1,
      lspServers: 1,
      monitors: 1,
      channels: 1,
      themes: 1,
      outputStyles: 1,
    });
    expect(
      inventory.components
        .filter((item) => item.destination.status === "available")
        .map((item) => [item.kind, item.label, item.destination.surface]),
    ).toEqual([
      ["skills", "toolkit:review", "skills"],
      ["commands", "toolkit:ship", "commands"],
      ["agents", "toolkit:reviewer", "agents"],
      ["hooks", "SessionStart · startup · command", "hooks"],
      ["mcpServers", "docs", "mcp"],
      ["lspServers", "fixture", "lsp"],
      ["monitors", "watch", "monitors"],
      ["channels", "Documentation", "channels"],
    ]);

    const skill = inventory.components.find((item) => item.kind === "skills")!;
    expect(skill.destination).toEqual({
      status: "available",
      surface: "skills",
      selection: {
        kind: "path",
        value: join(installPath, "skills", "review", "SKILL.md"),
      },
    });
    expect(skill.install).toMatchObject({
      scope: "project",
      projectPath,
      installPath,
      version: "1.0.0",
    });
  });

  test("keeps unsupported destination components visible and keys stable", () => {
    const { userDir, projectPath, settingsSources, plugin } = fixture();
    const first = listPluginComponents({
      userDir,
      projectDir: projectPath,
      settingsSources,
      plugin,
    });
    const second = listPluginComponents({
      userDir,
      projectDir: projectPath,
      settingsSources,
      plugin,
    });

    expect(second.components.map((item) => item.key))
      .toEqual(first.components.map((item) => item.key));
    expect(new Set(first.components.map((item) => item.key)).size)
      .toBe(first.components.length);
    expect(
      first.components
        .filter((item) => item.destination.status === "unavailable")
        .map((item) => [item.kind, item.label, item.destination.surface]),
    ).toEqual([
      ["commands", "toolkit:inline-check", "commands"],
      ["themes", "Night Shift", "theme-keys"],
      ["outputStyles", "Brief", "output-styles"],
    ]);
  });

  test("distinguishes exact installs even when their component names match", () => {
    const { userDir, root, installPath, settingsSources, plugin } = fixture();
    const secondInstall = join(root, "cache", "fixture", "toolkit", "2.0.0");
    mkdirSync(join(secondInstall, "skills", "review"), { recursive: true });
    writeFileSync(join(secondInstall, "skills", "review", "SKILL.md"), "# Review v2\n");
    mkdirSync(join(secondInstall, ".claude-plugin"), { recursive: true });
    writeFileSync(
      join(secondInstall, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: "toolkit" }),
    );
    plugin.installs.push({
      scope: "user",
      installPath: secondInstall,
      version: "2.0.0",
    });

    const skills = listPluginComponents({
      userDir,
      settingsSources,
      plugin,
    }).components.filter((item) => item.kind === "skills");

    expect(skills).toHaveLength(2);
    expect(skills.map((item) => item.label)).toEqual(["toolkit:review", "toolkit:review"]);
    expect(new Set(skills.map((item) => item.install.key)).size).toBe(2);
    expect(new Set(skills.map((item) => item.key)).size).toBe(2);
    expect(skills.map((item) => item.install.installPath).sort())
      .toEqual([installPath, secondInstall].sort());
  });

  test("rejects lexical and symlink component paths outside the install", () => {
    const { root, userDir, installPath, projectPath, settingsSources, plugin } = fixture();
    const outside = join(root, "outside");
    mkdirSync(join(outside, "skills", "escape"), { recursive: true });
    writeFileSync(join(outside, "skills", "escape", "SKILL.md"), "# Escape\n");
    mkdirSync(join(outside, "styles"), { recursive: true });
    writeFileSync(join(outside, "styles", "escape.md"), "---\nname: Escape\n---\n");
    symlinkSync(join(outside, "skills"), join(installPath, "linked-skills"));
    writeFileSync(
      join(installPath, ".claude-plugin", "plugin.json"),
      JSON.stringify({
        name: "toolkit",
        skills: ["../../../../outside/skills", "./linked-skills"],
        outputStyles: "../../../../outside/styles",
      }),
    );

    const inventory = listPluginComponents({
      userDir,
      projectDir: projectPath,
      settingsSources,
      plugin,
    });

    expect(inventory.components.some((item) => item.label.includes("escape"))).toBe(false);
    expect(inventory.components.some((item) => item.label === "Escape")).toBe(false);
  });
});

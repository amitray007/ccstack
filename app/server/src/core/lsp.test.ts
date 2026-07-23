import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildSettingsSources } from "./settings-sources";
import { listPlugins } from "./plugins";
import { listLspServers } from "./lsp";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeJSON(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function fixture(input: {
  marketplaceServers?: unknown;
  manifestServers?: unknown;
  lspFile?: unknown;
  installScope?: "user" | "project" | "local" | "managed";
  projectDir?: string;
  pluginName?: string;
  manifestMetadata?: Record<string, unknown>;
}) {
  const root = mkdtempSync(join(tmpdir(), "ccstack-lsp-"));
  roots.push(root);
  const userDir = join(root, ".claude");
  const pluginName = input.pluginName ?? "fixture-lsp";
  const marketplace = "fixture";
  const pluginId = `${pluginName}@${marketplace}`;
  const installPath = join(userDir, "plugins", "cache", marketplace, pluginName, "1.0.0");
  const marketplacePath = join(userDir, "plugins", "marketplaces", marketplace);
  mkdirSync(join(installPath, ".claude-plugin"), { recursive: true });
  const manifest: Record<string, unknown> = { name: pluginName, ...input.manifestMetadata };
  if (input.manifestServers !== undefined) manifest.lspServers = input.manifestServers;
  writeJSON(join(installPath, ".claude-plugin", "plugin.json"), manifest);
  if (input.lspFile !== undefined) writeJSON(join(installPath, ".lsp.json"), input.lspFile);
  writeJSON(join(marketplacePath, ".claude-plugin", "marketplace.json"), {
    name: marketplace,
    plugins: [{
      name: pluginName,
      displayName: "Fixture LSP",
      description: "Language intelligence fixture",
      source: `./plugins/${pluginName}`,
      ...(input.marketplaceServers !== undefined ? { lspServers: input.marketplaceServers } : {}),
    }],
  });
  writeJSON(join(userDir, "plugins", "known_marketplaces.json"), {
    [marketplace]: { source: { source: "github", repo: "example/fixture" }, installLocation: marketplacePath },
  });
  writeJSON(join(userDir, "plugins", "installed_plugins.json"), {
    version: 2,
    plugins: {
      [pluginId]: [{
        scope: input.installScope ?? "user",
        installPath,
        version: "1.0.0",
        ...(input.projectDir ? { projectPath: input.projectDir } : {}),
      }],
    },
  });
  writeJSON(join(userDir, "settings.json"), { enabledPlugins: { [pluginId]: true } });
  const settingsSources = buildSettingsSources({ userDir, projectDir: input.projectDir });
  const plugins = listPlugins({ userDir, projectDir: input.projectDir, settingsSources });
  return { root, userDir, installPath, pluginId, plugins };
}

describe("listLspServers", () => {
  test("reads marketplace-inline LSP definitions even when the plugin has no local declaration", () => {
    const binaryDir = mkdtempSync(join(tmpdir(), "ccstack-lsp-bin-"));
    roots.push(binaryDir);
    const binary = join(binaryDir, "fixture-language-server");
    writeFileSync(binary, "#!/bin/sh\nexit 0\n");
    chmodSync(binary, 0o755);
    const context = fixture({
      marketplaceServers: {
        fixture: {
          command: "fixture-language-server",
          extensionToLanguage: { ".fx": "fixture" },
        },
      },
    });

    const inventory = listLspServers({
      userDir: context.userDir,
      plugins: context.plugins,
      pathEnv: binaryDir,
    });

    expect(inventory.servers).toHaveLength(1);
    expect(inventory.servers[0]).toMatchObject({
      name: "fixture",
      pluginId: context.pluginId,
      installScope: "user",
      sourceKind: "marketplace",
      valid: true,
      binary: { status: "available", path: binary },
      configuration: {
        transport: "stdio",
        extensions: [{ extension: ".fx", language: "fixture" }],
      },
    });
  });

  test("resolves mixed declaration arrays and blocks traversal outside the plugin root", () => {
    const context = fixture({
      manifestServers: [
        "./.lsp.json",
        {
          inline: {
            command: "inline-server",
            extensionToLanguage: { ".in": "inline" },
          },
        },
        "../outside.json",
      ],
      lspFile: {
        fromFile: {
          command: "file-server",
          extensionToLanguage: { ".file": "file" },
        },
      },
    });

    const inventory = listLspServers({
      userDir: context.userDir,
      plugins: context.plugins,
      pathEnv: "",
    });

    expect(inventory.servers.map((server) => server.name).sort()).toEqual(["fromFile", "inline"]);
    expect(inventory.issues).toContainEqual(expect.objectContaining({
      code: "unsafe-lsp-path",
      pluginId: context.pluginId,
    }));
  });

  test("reports strict-schema errors without exposing environment values", () => {
    const context = fixture({
      marketplaceServers: {
        broken: {
          command: "server --stdio",
          args: [true],
          extensionToLanguage: {},
          env: { SECRET_TOKEN: "do-not-return" },
          mystery: true,
        },
      },
    });

    const inventory = listLspServers({
      userDir: context.userDir,
      plugins: context.plugins,
      pathEnv: "",
    });
    const server = inventory.servers[0]!;

    expect(server.valid).toBe(false);
    expect(server.configuration.envKeys).toEqual(["SECRET_TOKEN"]);
    expect(server.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(expect.arrayContaining([
      "command-contains-arguments",
      "missing-extension-map",
      "unknown-server-fields",
      "invalid-args",
    ]));
    expect(JSON.stringify(inventory)).not.toContain("do-not-return");
  });

  test("flags case collisions and conflicts without naming a winner", () => {
    const first = fixture({
      pluginName: "first-lsp",
      marketplaceServers: {
        first: {
          command: "first-server",
          extensionToLanguage: { ".TS": "typescript", ".ts": "typescriptreact" },
        },
      },
    });
    const second = fixture({
      pluginName: "second-lsp",
      marketplaceServers: {
        second: {
          command: "second-server",
          extensionToLanguage: { ".ts": "typescript" },
        },
      },
    });
    // Put both installed plugins under the same config root for one conflict inventory.
    const secondInstall = second.plugins[0]!.installs[0]!;
    const firstInstalledPath = join(first.userDir, "plugins", "installed_plugins.json");
    const installed = JSON.parse(readFile(firstInstalledPath));
    installed.plugins[second.plugins[0]!.id] = [{ ...secondInstall }];
    writeJSON(firstInstalledPath, installed);
    const firstSettingsPath = join(first.userDir, "settings.json");
    const settings = JSON.parse(readFile(firstSettingsPath));
    settings.enabledPlugins[second.plugins[0]!.id] = true;
    writeJSON(firstSettingsPath, settings);
    const secondMarketplace = JSON.parse(readFile(join(
      second.userDir,
      "plugins",
      "marketplaces",
      "fixture",
      ".claude-plugin",
      "marketplace.json",
    )));
    const firstMarketplacePath = join(
      first.userDir,
      "plugins",
      "marketplaces",
      "fixture",
      ".claude-plugin",
      "marketplace.json",
    );
    const firstMarketplace = JSON.parse(readFile(firstMarketplacePath));
    firstMarketplace.plugins.push(...secondMarketplace.plugins);
    writeJSON(firstMarketplacePath, firstMarketplace);
    const sources = buildSettingsSources({ userDir: first.userDir });
    const plugins = listPlugins({ userDir: first.userDir, settingsSources: sources });

    const inventory = listLspServers({ userDir: first.userDir, plugins, pathEnv: "" });

    expect(inventory.servers).toHaveLength(2);
    expect(inventory.servers.every((server) => server.conflicts.includes(".ts"))).toBe(true);
    expect(inventory.servers.flatMap((server) => server.diagnostics)
      .some((diagnostic) => diagnostic.code === "case-colliding-extension")).toBe(true);
    expect(inventory.servers.flatMap((server) => server.diagnostics)
      .filter((diagnostic) => diagnostic.code === "extension-conflict")
      .every((diagnostic) => diagnostic.message.includes("not a stable winner"))).toBe(true);
  });

  test("surfaces the five-dismissal recommendation latch as read-only state", () => {
    const context = fixture({ marketplaceServers: null });
    writeJSON(join(context.root, ".claude.json"), {
      lspRecommendationIgnoredCount: 5,
      lspRecommendationNeverPlugins: ["typescript-lsp@claude-plugins-official"],
    });

    const inventory = listLspServers({
      userDir: context.userDir,
      plugins: context.plugins,
      pathEnv: "",
    });

    expect(inventory.recommendation).toEqual({
      status: "auto-disabled",
      ignoredCount: 5,
      neverPlugins: ["typescript-lsp@claude-plugins-official"],
      readOnly: true,
    });
  });

  test("identifies ccstack-authored source separately from Claude's install cache", () => {
    const context = fixture({
      manifestServers: "./.lsp.json",
      manifestMetadata: {
        ccstack: {
          kind: "custom-lsp",
          schemaVersion: 1,
          sourceRoot: "/fixture/authored/ccstack-lsp-demo",
        },
      },
      lspFile: {
        demo: {
          command: "demo-lsp",
          extensionToLanguage: { ".demo": "demo" },
        },
      },
    });

    const inventory = listLspServers({
      userDir: context.userDir,
      plugins: context.plugins,
      pathEnv: "",
    });

    expect(inventory.servers[0]).toMatchObject({
      authoredByCcstack: true,
      authoredSourcePath: "/fixture/authored/ccstack-lsp-demo",
    });
  });
});

function readFile(path: string) {
  return readFileSync(path, "utf8");
}

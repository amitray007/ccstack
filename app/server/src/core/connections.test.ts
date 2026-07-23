import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { listChannels } from "./channels";
import { customConnectionSourceRoot, planCustomConnection } from "./custom-connections";
import { listMonitors } from "./monitors";
import type { PluginListItem } from "./plugins";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeJSON(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function pluginFixture(manifest: Record<string, unknown>, scope: "user" | "project" = "user") {
  const root = mkdtempSync(join(tmpdir(), "ccstack-connections-"));
  roots.push(root);
  const installPath = join(root, "cache", "fixture", "1.0.0");
  writeJSON(join(installPath, ".claude-plugin", "plugin.json"), {
    name: "fixture",
    displayName: "Fixture",
    ...manifest,
  });
  const plugin: PluginListItem = {
    id: "fixture@market",
    name: "fixture",
    marketplace: "market",
    displayName: "Fixture",
    description: "Connection fixture",
    version: "1.0.0",
    versionKind: "pinned",
    installs: [{
      scope,
      installPath,
      version: "1.0.0",
      ...(scope === "project" ? { projectPath: join(root, "project") } : {}),
    }],
    installed: true,
    availableInProject: true,
    marketplaceKnown: true,
    configuredState: "enabled",
    effectiveEnabled: true,
    defaultEnabled: true,
    winningSource: scope === "project" ? "projectSettings" : "userSettings",
    perTier: [],
    components: {
      skills: 0,
      commands: 0,
      agents: 0,
      hooks: 0,
      mcpServers: 0,
      lspServers: 0,
      monitors: 0,
      channels: 0,
      themes: 0,
      outputStyles: 0,
    },
    dependencies: [],
    reverseDependents: [],
    manifestPath: join(installPath, ".claude-plugin", "plugin.json"),
    installPath,
    risks: [],
  };
  return { root, installPath, plugin };
}

describe("connection inventories", () => {
  test("loads monitor files, reports shadowing, and flags session-relative commands", () => {
    const fixture = pluginFixture({
      experimental: { monitors: "./monitor-list.json" },
    });
    writeJSON(join(fixture.installPath, "monitor-list.json"), [{
      name: "ci-watch",
      command: "./watch.sh",
      description: "Reports CI state",
      when: "always",
    }]);
    writeJSON(join(fixture.installPath, "monitors", "monitors.json"), []);

    const inventory = listMonitors({ plugins: [fixture.plugin] });

    expect(inventory.monitors).toEqual([
      expect.objectContaining({
        name: "ci-watch",
        installScope: "user",
        bareRelativeCommand: true,
        valid: true,
      }),
    ]);
    expect(inventory.monitors[0]!.diagnostics).toContainEqual(expect.objectContaining({
      code: "relative-monitor-command",
      severity: "warning",
    }));
    expect(inventory.issues).toContainEqual(expect.objectContaining({
      code: "folder-shadowed-by-manifest",
    }));
  });

  test("joins channels to MCP servers without returning credential values", () => {
    const fixture = pluginFixture({
      mcpServers: {
        telegram: { command: "telegram-channel", env: { BOT_TOKEN: "must-not-leak" } },
      },
      channels: [{
        server: "telegram",
        displayName: "Telegram",
        userConfig: {
          bot_token: {
            type: "string",
            title: "Bot token",
            sensitive: true,
            default: "must-not-leak-either",
          },
        },
      }],
    });

    const inventory = listChannels({
      plugins: [fixture.plugin],
      settingsSources: [{
        source: "policySettings",
        value: {
          channelsEnabled: true,
          allowedChannelPlugins: [{ marketplace: "market", plugin: "fixture" }],
        },
      }],
    });

    expect(inventory.channels[0]).toMatchObject({
      displayName: "Telegram",
      serverJoinResolves: true,
      allowlistState: "allowed",
      launchCommand: "claude --channels plugin:fixture@market",
      sensitiveConfigKeys: ["bot_token"],
      configuration: {
        transport: "stdio",
        command: "telegram-channel",
        args: [],
      },
    });
    expect(JSON.stringify(inventory)).not.toContain("must-not-leak");
  });

  test("keeps channel org gates policy-only and reports inert lower-tier keys", () => {
    const fixture = pluginFixture({
      mcpServers: { inbox: { command: "inbox-channel" } },
      channels: [{ server: "inbox" }],
    });
    const inventory = listChannels({
      plugins: [fixture.plugin],
      settingsSources: [{
        source: "userSettings",
        value: { channelsEnabled: true, allowedChannelPlugins: [] },
      }],
    });

    expect(inventory.policy).toEqual({
      channelsEnabled: undefined,
      channelsEnabledSource: undefined,
      allowedChannelPlugins: undefined,
      allowedChannelPluginsSource: undefined,
      readOnly: true,
    });
    expect(inventory.issues).toHaveLength(2);
    expect(inventory.issues.every((issue) => issue.code === "dead-channel-policy")).toBe(true);
  });
});

describe("planCustomConnection", () => {
  test("creates reviewed monitor and channel plugins without writing to disk", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-custom-connections-"));
    roots.push(root);
    const monitor = planCustomConnection(root, {
      kind: "monitor",
      mode: "create",
      scope: "user",
      definition: {
        name: "ci-watch",
        command: "watch-ci",
        description: "Reports CI state",
        when: "always",
      },
    }, () => "1234abcd");
    const channel = planCustomConnection(root, {
      kind: "channel",
      mode: "create",
      scope: "user",
      definition: {
        name: "inbox",
        displayName: "Inbox",
        transport: "http",
        url: "https://example.com/mcp",
        args: [],
      },
    }, () => "1234abcd");

    expect(monitor.diff.files).toHaveLength(3);
    expect(monitor.diff.files[2]!.after).toContain('"when": "always"');
    expect(channel.diff.files).toHaveLength(2);
    expect(channel.diff.files[1]!.after).toContain('"channels"');
    expect(channel.commands.at(-1)).toEqual([
      "claude", "plugin", "install", channel.pluginId, "--scope", "user",
    ]);
    expect(Bun.file(monitor.diff.files[0]!.path).exists()).resolves.toBe(false);
  });

  test("keeps shared and private source roots in their intended locations", () => {
    const input = {
      userDir: "/fixture/.claude",
      projectDir: "/fixture/project",
      kind: "monitor" as const,
      pluginName: "ccstack-monitor-ci",
    };
    expect(customConnectionSourceRoot({ ...input, scope: "project" }))
      .toBe("/fixture/project/.ccstack/monitors/ccstack-monitor-ci");
    expect(customConnectionSourceRoot({ ...input, scope: "local" }))
      .toMatch(/^\/fixture\/\.claude\/ccstack\/projects\/[a-f0-9]{12}\/monitors\//);
  });
});

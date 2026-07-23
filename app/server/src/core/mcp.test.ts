import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { listMcpServers } from "./mcp";
import type { SourcedSettings } from "./effective-config";

let root = "";
let userDir = "";
let projectDir = "";
let claudeJsonPath = "";
let managedPath = "";

function writeJSON(path: string, value: unknown) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function inventory(settingsSources: SourcedSettings[] = [], plugins: Array<{ pluginId: string; installPath: string }> = []) {
  return listMcpServers({ userDir, projectDir, projectLabel: "fixture", settingsSources, plugins, managedMcpPath: managedPath });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ccstack-mcp-"));
  userDir = join(root, ".claude");
  projectDir = join(root, "project");
  claudeJsonPath = join(root, ".claude.json");
  managedPath = join(root, "managed-mcp.json");
  mkdirSync(userDir, { recursive: true });
  mkdirSync(projectDir, { recursive: true });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("MCP read model", () => {
  test("normalizes transports, redacts credentials, and never serializes their values", () => {
    writeJSON(claudeJsonPath, {
      mcpServers: {
        localTools: { command: "npx", args: ["-y", "tools"] },
        api: { type: "streamable-http", url: "https://user:pass@example.test/mcp?token=real", headers: { Authorization: "Bearer real-secret" } },
        oldRemote: { type: "sse", url: "https://example.test/sse" },
        socket: { type: "ws", url: "wss://example.test/mcp" },
      },
    });

    const result = inventory();
    expect(result.servers.map((server) => server.transport).sort()).toEqual(["http", "sse", "stdio", "ws"]);
    const api = result.servers.find((server) => server.name === "api")!;
    expect(api.hardcodedSecretFields).toEqual(["headers.Authorization"]);
    expect(api.endpointLabel).toBe("https://example.test/mcp");
    expect(api.safeDefinition.headers).toEqual([{ key: "Authorization", valueKind: "configured" }]);
    expect(JSON.stringify(result)).not.toContain("real-secret");
    expect(JSON.stringify(result)).not.toContain("user:pass");
  });

  test("resolves local over project over user as whole definitions", () => {
    writeJSON(claudeJsonPath, {
      mcpServers: { duplicate: { command: "user-command", env: { USER_ONLY: "yes" } } },
      projects: { [projectDir]: { mcpServers: { duplicate: { command: "local-command" } } } },
    });
    writeJSON(join(projectDir, ".mcp.json"), {
      mcpServers: { duplicate: { command: "project-command", args: ["project"] } },
    });

    const matches = inventory().servers.filter((server) => server.name === "duplicate");
    expect(matches).toHaveLength(3);
    const effective = matches.find((server) => server.effective)!;
    expect(effective.source.kind).toBe("local");
    expect(effective.safeDefinition.command).toBe("local-command");
    expect(effective.safeDefinition.env).toBeUndefined();
    expect(matches.filter((server) => !server.effective).every((server) => server.shadowedBy?.kind === "local")).toBe(true);
  });

  test("flags fields that belong to a different transport schema", () => {
    writeJSON(claudeJsonPath, {
      mcpServers: {
        stdioWithHeaders: { command: "server", headers: { Authorization: "${TOKEN}" } },
        remoteWithEnv: { type: "http", url: "https://example.test", env: { TOKEN: "${TOKEN}" } },
      },
    });
    const result = inventory();
    const stdio = result.servers.find((server) => server.name === "stdioWithHeaders")!;
    const remote = result.servers.find((server) => server.name === "remoteWithEnv")!;
    expect(stdio.diagnostics.some((entry) => entry.code === "incompatible-headers")).toBe(true);
    expect(remote.diagnostics.some((entry) => entry.code === "incompatible-env")).toBe(true);
  });

  test("keeps approved, rejected, pending, and not-gated access distinct", () => {
    writeJSON(claudeJsonPath, {
      mcpServers: { global: { command: "global" } },
      projects: { [projectDir]: { enabledMcpjsonServers: ["approved"], disabledMcpjsonServers: ["rejected"], hasTrustDialogAccepted: true } },
    });
    writeJSON(join(projectDir, ".mcp.json"), {
      mcpServers: {
        approved: { command: "one" },
        rejected: { command: "two" },
        pending: { command: "three" },
      },
    });

    const result = inventory();
    expect(Object.fromEntries(result.servers.map((server) => [server.name, server.access]))).toEqual({
      approved: "approved",
      rejected: "rejected",
      pending: "pending",
      global: "not-gated",
    });
    expect(result.trust.accepted).toBe(true);
  });

  test("reports conflicting approval sources without guessing away the rejection", () => {
    writeJSON(claudeJsonPath, { projects: { [projectDir]: { enabledMcpjsonServers: ["server"] } } });
    writeJSON(join(projectDir, ".mcp.json"), { mcpServers: { server: { command: "server" } } });
    const result = inventory([{ source: "userSettings", value: { disabledMcpjsonServers: ["server"] } }]);
    const server = result.servers[0]!;
    expect(server.access).toBe("rejected");
    expect(server.diagnostics.some((entry) => entry.code === "approval-conflict")).toBe(true);
    expect(server.approvalOpinions).toHaveLength(2);
  });

  test("exposes a scoped enablement control for shared project servers", () => {
    writeJSON(claudeJsonPath, {});
    writeJSON(join(projectDir, ".mcp.json"), { mcpServers: { server: { command: "server" } } });
    const pending = inventory().servers[0]!;
    expect(pending.enablement).toMatchObject({
      enabled: false,
      canToggle: true,
      mechanism: "project-access",
    });

    const approved = inventory([{
      source: "localSettings",
      value: { enabledMcpjsonServers: ["server"] },
    }]).servers[0]!;
    expect(approved.enablement.enabled).toBe(true);
  });

  test("matches plugin registered names in deniedMcpServers and allows a local reversal", () => {
    writeJSON(claudeJsonPath, {});
    const pluginRoot = join(root, "plugin");
    writeJSON(join(pluginRoot, ".claude-plugin", "plugin.json"), {
      mcpServers: { tools: { command: "tools" } },
    });
    const result = inventory([{
      source: "localSettings",
      value: { deniedMcpServers: [{ serverName: "plugin:catalog@official:tools" }] },
    }], [{ pluginId: "catalog@official", installPath: pluginRoot }]);
    const server = result.servers[0]!;
    expect(server.resolution).toBe("policy-blocked");
    expect(server.restrictionOpinions).toEqual([{ source: "localSettings", kind: "denied" }]);
    expect(server.enablement).toMatchObject({
      enabled: false,
      canToggle: true,
      mechanism: "settings-deny",
    });
  });

  test("offers structured editing for simple User and Local definitions but not hidden fields", () => {
    writeJSON(claudeJsonPath, {
      mcpServers: {
        simple: { command: "simple" },
        complex: { command: "complex", env: { TOKEN: "hidden" } },
      },
      projects: {
        [projectDir]: { mcpServers: { private: { type: "http", url: "https://example.test" } } },
      },
    });
    const byName = Object.fromEntries(inventory().servers.map((server) => [server.name, server]));
    expect(byName.simple!.definitionEditability).toMatchObject({
      canEdit: true,
      method: "claude-replace",
    });
    expect(byName.private!.definitionEditability).toMatchObject({
      canEdit: true,
      method: "claude-replace",
    });
    expect(byName.complex!.definitionEditability).toMatchObject({
      canEdit: false,
      method: null,
      reason: expect.stringContaining("hidden"),
    });
  });

  test("managed configuration is exclusive even when its server map is empty", () => {
    writeJSON(claudeJsonPath, { mcpServers: { user: { command: "user" } }, claudeAiMcpEverConnected: ["Notion"] });
    writeJSON(managedPath, { mcpServers: {} });
    const result = inventory();
    expect(result.managedExclusive).toBe(true);
    expect(result.servers.every((server) => !server.effective && server.resolution === "suppressed-by-managed")).toBe(true);
  });

  test("discovers plugin inline and file declarations while refusing traversal", () => {
    writeJSON(claudeJsonPath, {});
    const inlineRoot = join(root, "inline-plugin");
    writeJSON(join(inlineRoot, ".claude-plugin", "plugin.json"), { mcpServers: { inline: { command: "inline" } } });
    const fileRoot = join(root, "file-plugin");
    writeJSON(join(fileRoot, ".claude-plugin", "plugin.json"), { mcpServers: ["servers.json", "../../outside.json"] });
    writeJSON(join(fileRoot, "servers.json"), { mcpServers: { remote: { type: "http", url: "https://example.test/mcp" } } });

    const result = inventory([], [
      { pluginId: "inline@market", installPath: inlineRoot },
      { pluginId: "file@market", installPath: fileRoot },
    ]);
    expect(result.servers.map((server) => server.registeredName).sort()).toEqual(["plugin:file@market:remote", "plugin:inline@market:inline"]);
    expect(result.issues.some((entry) => entry.code === "plugin-path-escape")).toBe(true);
    expect(result.servers.every((server) => server.effectTiming === "reload-plugins")).toBe(true);
  });

  test("surfaces malformed files and legacy config without treating either as a server", () => {
    writeFileSync(join(projectDir, ".mcp.json"), "{ invalid");
    writeJSON(join(userDir, "mcp.json"), { mcpServers: { stale: { command: "stale" } } });
    writeJSON(claudeJsonPath, {});
    const result = inventory();
    expect(result.servers).toEqual([]);
    expect(result.issues.map((entry) => entry.code)).toEqual(expect.arrayContaining(["invalid-json", "legacy-mcp-config"]));
  });

  test("uses the auth cache as a read-only signal", () => {
    writeJSON(claudeJsonPath, { mcpServers: { remote: { type: "http", url: "https://example.test" } } });
    writeJSON(join(userDir, "mcp-needs-auth-cache.json"), { remote: { timestamp: 1 } });
    expect(inventory().servers[0]?.auth).toBe("needs-auth");
  });
});

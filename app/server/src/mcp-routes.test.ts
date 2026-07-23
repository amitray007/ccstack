import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "./index";
import type { McpCliOperationRequest } from "./core/mcp-cli-operations";

let root = "";
let userDir = "";
let projectDir = "";

function writeJSON(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ccstack-mcp-http-"));
  userDir = join(root, ".claude");
  projectDir = join(root, "project");
  mkdirSync(userDir, { recursive: true });
  mkdirSync(projectDir, { recursive: true });
  writeJSON(join(root, ".claude.json"), {
    mcpServers: { global: { command: "global", env: { API_TOKEN: "literal-secret" } } },
    projects: { [projectDir]: { mcpServers: { private: { command: "private" } } } },
    claudeAiMcpEverConnected: ["Notion"],
  });
  writeJSON(join(projectDir, ".mcp.json"), { mcpServers: { shared: { type: "http", url: "https://example.test/mcp" } } });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("GET /api/mcp", () => {
  test("global view returns only globally owned server definitions", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const response = await app.request("/api/mcp");
    expect(response.status).toBe(200);
    const body = await response.json() as { servers: Array<{ name: string; source: { kind: string } }> };
    expect(body.servers.map((server) => server.name).sort()).toEqual(["Notion", "global"]);
    expect(body.servers.every((server) => server.source.kind === "user" || server.source.kind === "connector")).toBe(true);
    expect(JSON.stringify(body)).not.toContain("literal-secret");
  });

  test("project view returns only project and local definitions", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const response = await app.request(`/api/mcp?view=project&projectDir=${encodeURIComponent(projectDir)}`);
    expect(response.status).toBe(200);
    const body = await response.json() as { servers: Array<{ name: string; source: { kind: string } }> };
    expect(body.servers.map((server) => server.name).sort()).toEqual(["private", "shared"]);
    expect(body.servers.every((server) => server.source.kind === "local" || server.source.kind === "project")).toBe(true);
  });

  test("project view requires a project directory", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const response = await app.request("/api/mcp?view=project");
    expect(response.status).toBe(400);
  });
});

describe("MCP project operation routes", () => {
  test("previews without exposing the secret-bearing file, then applies the reviewed edit", async () => {
    writeJSON(join(projectDir, ".mcp.json"), {
      mcpServers: {
        shared: {
          type: "http",
          url: "https://old.example/mcp",
          headers: { Authorization: "Bearer route-secret" },
        },
      },
    });
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const operation = {
      action: "edit",
      name: "shared",
      definition: { type: "http", url: "https://new.example/mcp", timeout: 5000 },
    };
    const query = `projectDir=${encodeURIComponent(projectDir)}`;
    const previewResponse = await app.request(`/api/mcp/project/operations/preview?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    });
    expect(previewResponse.status).toBe(200);
    const previewText = await previewResponse.text();
    expect(previewText).not.toContain("route-secret");
    const preview = JSON.parse(previewText) as { fingerprint: string; summary: string };
    expect(preview.summary).toContain("shared");

    const applyResponse = await app.request(`/api/mcp/project/operations/apply?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(applyResponse.status).toBe(200);
    const file = readFileSync(join(projectDir, ".mcp.json"), "utf8");
    expect(file).toContain("https://new.example/mcp");
    expect(file).toContain("Bearer route-secret");
  });

  test("returns a sanitized conflict when the file changes after review", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const operation = {
      action: "delete",
      name: "shared",
    };
    const query = `projectDir=${encodeURIComponent(projectDir)}`;
    const previewResponse = await app.request(`/api/mcp/project/operations/preview?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    });
    const preview = await previewResponse.json() as { fingerprint: string };
    writeJSON(join(projectDir, ".mcp.json"), {
      mcpServers: { shared: { type: "http", url: "https://changed.example", headers: { Authorization: "private" } } },
    });
    const response = await app.request(`/api/mcp/project/operations/apply?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain("private");
  });
});

describe("MCP enablement routes", () => {
  test("disables and re-enables a User server through global settings", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const inventory = await (await app.request("/api/mcp")).json() as {
      servers: Array<{ id: string; name: string; enablement: { enabled: boolean; canToggle: boolean } }>;
    };
    const server = inventory.servers.find((item) => item.name === "global")!;
    expect(server.enablement).toMatchObject({ enabled: true, canToggle: true });

    const operation = { id: server.id, enabled: false };
    const preview = await (await app.request("/api/mcp/enablement/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    })).json() as { fingerprint: string };
    const applied = await app.request("/api/mcp/enablement/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(applied.status).toBe(200);
    expect(JSON.parse(readFileSync(join(userDir, "settings.json"), "utf8")).deniedMcpServers)
      .toEqual([{ serverName: "global" }]);

    const disabled = await (await app.request("/api/mcp")).json() as {
      servers: Array<{ id: string; name: string; enablement: { enabled: boolean; canToggle: boolean } }>;
    };
    const disabledServer = disabled.servers.find((item) => item.name === "global")!;
    expect(disabledServer.enablement).toMatchObject({ enabled: false, canToggle: true });
  });

  test("uses project access settings for a shared .mcp.json server", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const query = `projectDir=${encodeURIComponent(projectDir)}`;
    const inventory = await (await app.request(`/api/mcp?view=project&${query}`)).json() as {
      servers: Array<{ id: string; name: string }>;
    };
    const server = inventory.servers.find((item) => item.name === "shared")!;
    const operation = { id: server.id, enabled: true };
    const preview = await (await app.request(`/api/mcp/enablement/preview?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    })).json() as { fingerprint: string };
    const applied = await app.request(`/api/mcp/enablement/apply?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(applied.status).toBe(200);
    expect(JSON.parse(readFileSync(join(projectDir, ".claude", "settings.local.json"), "utf8")).enabledMcpjsonServers)
      .toEqual(["shared"]);
  });
});

describe("MCP Claude CLI operation routes", () => {
  test("previews a User server add without invoking Claude, then confirms the registry change", async () => {
    let calls = 0;
    let received: McpCliOperationRequest | undefined;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      serveWebAssets: false,
      runMcpOperation: async (request) => {
        calls += 1;
        received = request;
        const path = join(root, ".claude.json");
        const file = JSON.parse(readFileSync(path, "utf8"));
        file.mcpServers.added = { type: "stdio", command: "npx", args: ["server"] };
        writeJSON(path, file);
        return { exitCode: 0, stdout: "Added", stderr: "" };
      },
    });
    const operation = {
      action: "create",
      scope: "user",
      name: "added",
      definition: { type: "stdio", command: "npx", args: ["server"] },
    };
    const previewResponse = await app.request("/api/mcp/cli/operations/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    });
    expect(previewResponse.status).toBe(200);
    expect(calls).toBe(0);
    const preview = await previewResponse.json() as { fingerprint: string; summary: string };
    expect(preview.summary).toContain("user");

    const applyResponse = await app.request("/api/mcp/cli/operations/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(applyResponse.status).toBe(200);
    expect(calls).toBe(1);
    expect(received).toMatchObject({
      action: "create",
      scope: "user",
      name: "added",
      userDir,
    });
  });

  test("removes a Local server from the selected project through Claude", async () => {
    let received: McpCliOperationRequest | undefined;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      serveWebAssets: false,
      runMcpOperation: async (request) => {
        received = request;
        const path = join(root, ".claude.json");
        const file = JSON.parse(readFileSync(path, "utf8"));
        delete file.projects[projectDir].mcpServers.private;
        writeJSON(path, file);
        return { exitCode: 0, stdout: "Removed", stderr: "" };
      },
    });
    const operation = { action: "delete", scope: "local", name: "private" };
    const query = `projectDir=${encodeURIComponent(projectDir)}`;
    const previewResponse = await app.request(`/api/mcp/cli/operations/preview?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    });
    const preview = await previewResponse.json() as { fingerprint: string };
    const response = await app.request(`/api/mcp/cli/operations/apply?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(response.status).toBe(200);
    expect(received).toMatchObject({ scope: "local", projectDir });
  });

  test("reviews and applies a Global User definition replacement with an exact rollback baseline", async () => {
    const path = join(root, ".claude.json");
    const initial = JSON.parse(readFileSync(path, "utf8"));
    initial.mcpServers.editable = { command: "old-server", args: ["one"] };
    writeJSON(path, initial);
    let received: McpCliOperationRequest | undefined;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      serveWebAssets: false,
      runMcpOperation: async (request) => {
        received = request;
        const file = JSON.parse(readFileSync(path, "utf8"));
        file.mcpServers.editable = { command: "new-server", args: ["two"] };
        writeJSON(path, file);
        return { exitCode: 0, stdout: "Updated", stderr: "" };
      },
    });
    const operation = {
      action: "replace",
      scope: "user",
      name: "editable",
      definition: { type: "stdio", command: "new-server", args: ["two"] },
    };
    const previewResponse = await app.request("/api/mcp/cli/operations/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    });
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as { fingerprint: string; summary: string };
    expect(preview.summary).toContain("Update user");

    const applyResponse = await app.request("/api/mcp/cli/operations/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(applyResponse.status).toBe(200);
    expect(received).toMatchObject({
      action: "replace",
      scope: "user",
      originalDefinition: { type: "stdio", command: "old-server", args: ["one"] },
    });
  });

  test("applies the same reviewed replacement flow to a project-private Local definition", async () => {
    const path = join(root, ".claude.json");
    let received: McpCliOperationRequest | undefined;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      serveWebAssets: false,
      runMcpOperation: async (request) => {
        received = request;
        const file = JSON.parse(readFileSync(path, "utf8"));
        file.projects[projectDir].mcpServers.private = { command: "new-private" };
        writeJSON(path, file);
        return { exitCode: 0, stdout: "Updated", stderr: "" };
      },
    });
    const operation = {
      action: "replace",
      scope: "local",
      name: "private",
      definition: { type: "stdio", command: "new-private" },
    };
    const query = `projectDir=${encodeURIComponent(projectDir)}`;
    const preview = await (await app.request(`/api/mcp/cli/operations/preview?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    })).json() as { fingerprint: string };
    const response = await app.request(`/api/mcp/cli/operations/apply?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(response.status).toBe(200);
    expect(received).toMatchObject({
      action: "replace",
      scope: "local",
      projectDir,
      originalDefinition: { type: "stdio", command: "private" },
    });
  });

  test("rejects stale confirmations and does not claim success without a registry change", async () => {
    let calls = 0;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      serveWebAssets: false,
      runMcpOperation: async () => {
        calls += 1;
        return { exitCode: 0, stdout: "Added", stderr: "" };
      },
    });
    const operation = {
      action: "create",
      scope: "user",
      name: "unconfirmed",
      definition: { type: "http", url: "https://example.test/mcp" },
    };
    const stale = await app.request("/api/mcp/cli/operations/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: "stale" }),
    });
    expect(stale.status).toBe(409);
    expect(calls).toBe(0);

    const previewResponse = await app.request("/api/mcp/cli/operations/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    });
    const preview = await previewResponse.json() as { fingerprint: string };
    const unconfirmed = await app.request("/api/mcp/cli/operations/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation, fingerprint: preview.fingerprint }),
    });
    expect(unconfirmed.status).toBe(502);
    expect(await unconfirmed.json()).toMatchObject({ error: expect.stringContaining("did not confirm") });
  });
});

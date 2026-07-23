import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "./index";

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

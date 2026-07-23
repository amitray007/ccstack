import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyMcpProjectOperation,
  planMcpProjectOperation,
  type McpProjectOperation,
} from "./mcp-mutations";

function fixture() {
  const projectDir = mkdtempSync(join(tmpdir(), "ccstack-mcp-mutation-"));
  mkdirSync(join(projectDir, ".claude"), { recursive: true });
  return projectDir;
}

function apply(projectDir: string, operation: McpProjectOperation) {
  const preview = planMcpProjectOperation(projectDir, operation).preview;
  return applyMcpProjectOperation(projectDir, operation, preview.fingerprint);
}

describe("MCP project mutations", () => {
  test("edits safe fields while preserving hidden and unknown fields byte-for-byte", () => {
    const projectDir = fixture();
    const path = join(projectDir, ".mcp.json");
    writeFileSync(path, `{
  "projectNote": "keep exactly",
  "mcpServers": {
    "api": {
      "type": "http",
      "url": "https://old.example/mcp",
      "headers": { "Authorization": "Bearer secret" },
      "futureField": { "nested": true }
    }
  }
}
`);
    const operation: McpProjectOperation = {
      action: "edit",
      name: "api",
      definition: { type: "http", url: "https://new.example/mcp", timeout: 5000, alwaysLoad: false },
    };
    expect(apply(projectDir, operation).status).toBe("applied");
    const after = readFileSync(path, "utf8");
    expect(after).toContain('"projectNote": "keep exactly"');
    expect(after).toContain('"Authorization": "Bearer secret"');
    expect(after).toContain('"futureField": { "nested": true }');
    expect(JSON.parse(after).mcpServers.api).toMatchObject({
      url: "https://new.example/mcp",
      timeout: 5000,
      alwaysLoad: false,
    });
  });

  test("refuses transport changes that could discard hidden fields", () => {
    const projectDir = fixture();
    writeFileSync(join(projectDir, ".mcp.json"), JSON.stringify({
      mcpServers: { api: { type: "http", url: "https://example.test", headers: { Authorization: "secret" } } },
    }));
    expect(() => planMcpProjectOperation(projectDir, {
      action: "edit",
      name: "api",
      definition: { type: "stdio", command: "api-server" },
    })).toThrow("Changing transport");
  });

  test("does not report default optional fields as changes", () => {
    const projectDir = fixture();
    writeFileSync(join(projectDir, ".mcp.json"), JSON.stringify({
      mcpServers: { api: { type: "http", url: "https://example.test" } },
    }));
    const plan = planMcpProjectOperation(projectDir, {
      action: "edit",
      name: "api",
      definition: { type: "http", url: "https://example.test", timeout: null, alwaysLoad: null },
    });
    expect(plan.preview.changes).toEqual([]);
    expect(plan.diff.files[0]?.before).toBe(plan.diff.files[0]?.after);
  });

  test("writes approval choices to project-local settings without touching sibling keys", () => {
    const projectDir = fixture();
    writeFileSync(join(projectDir, ".mcp.json"), JSON.stringify({
      mcpServers: { api: { type: "http", url: "https://example.test" } },
    }));
    const path = join(projectDir, ".claude", "settings.local.json");
    writeFileSync(path, `{
  "permissions": { "allow": ["Read"] },
  "enabledMcpjsonServers": ["other"],
  "disabledMcpjsonServers": ["api"]
}`);
    expect(apply(projectDir, { action: "access", name: "api", state: "approved" }).status).toBe("applied");
    const after = JSON.parse(readFileSync(path, "utf8"));
    expect(after.permissions).toEqual({ allow: ["Read"] });
    expect(after.enabledMcpjsonServers).toEqual(["other", "api"]);
    expect(after.disabledMcpjsonServers).toBeUndefined();
  });

  test("creates and removes a project server through reviewed operations", () => {
    const projectDir = fixture();
    const create: McpProjectOperation = {
      action: "create",
      name: "worker",
      definition: { type: "stdio", command: "node", args: ["worker.js"], alwaysLoad: true },
    };
    expect(apply(projectDir, create).status).toBe("applied");
    expect(JSON.parse(readFileSync(join(projectDir, ".mcp.json"), "utf8")).mcpServers.worker).toEqual({
      type: "stdio",
      command: "node",
      args: ["worker.js"],
      alwaysLoad: true,
    });
    expect(apply(projectDir, { action: "delete", name: "worker" }).status).toBe("applied");
    expect(JSON.parse(readFileSync(join(projectDir, ".mcp.json"), "utf8")).mcpServers.worker).toBeUndefined();
  });

  test("rejects apply when the reviewed file changed", () => {
    const projectDir = fixture();
    const path = join(projectDir, ".mcp.json");
    writeFileSync(path, JSON.stringify({ mcpServers: { api: { type: "http", url: "https://old.example" } } }));
    const operation: McpProjectOperation = {
      action: "edit",
      name: "api",
      definition: { type: "http", url: "https://new.example" },
    };
    const preview = planMcpProjectOperation(projectDir, operation).preview;
    writeFileSync(path, JSON.stringify({ mcpServers: { api: { type: "http", url: "https://elsewhere.example" } } }));
    expect(applyMcpProjectOperation(projectDir, operation, preview.fingerprint).status).toBe("conflict");
    expect(readFileSync(path, "utf8")).toContain("elsewhere.example");
  });
});

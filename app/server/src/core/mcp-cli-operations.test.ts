import { describe, expect, test } from "bun:test";
import {
  mcpCliEditableDefinition,
  mcpCliOperationArgs,
  parseMcpCliOperation,
  planMcpCliOperation,
  runMcpReplacement,
  type McpCliOperationRequest,
} from "./mcp-cli-operations";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("MCP Claude CLI operations", () => {
  test("constructs stdio add commands as an argv array with an explicit separator", () => {
    expect(mcpCliOperationArgs({
      action: "create",
      scope: "user",
      name: "shop",
      definition: { type: "stdio", command: "npx", args: ["-y", "@shopify/dev-mcp"] },
      userDir: "/config",
    })).toEqual([
      "claude", "mcp", "add", "--scope", "user", "shop", "--",
      "npx", "-y", "@shopify/dev-mcp",
    ]);
  });

  test("constructs remote and removal commands without a shell", () => {
    expect(mcpCliOperationArgs({
      action: "create",
      scope: "local",
      name: "sentry",
      definition: { type: "http", url: "https://mcp.sentry.dev/mcp" },
      userDir: "/config",
      projectDir: "/project",
    })).toEqual([
      "claude", "mcp", "add", "--scope", "local",
      "--transport", "http", "sentry", "https://mcp.sentry.dev/mcp",
    ]);
    expect(mcpCliOperationArgs({
      action: "delete",
      scope: "local",
      name: "sentry",
      userDir: "/config",
      projectDir: "/project",
    })).toEqual(["claude", "mcp", "remove", "--scope", "local", "sentry"]);
  });

  test("rejects unsupported CLI-only fields and WebSocket transport", () => {
    expect(() => parseMcpCliOperation({
      action: "create",
      scope: "user",
      name: "ws",
      definition: { type: "ws", url: "wss://example.test" },
    })).toThrow("WebSocket");
    expect(() => parseMcpCliOperation({
      action: "create",
      scope: "user",
      name: "slow",
      definition: { type: "http", url: "https://example.test", timeout: 5000 },
    })).toThrow("timeout");
  });

  test("binds previews to whether the exact scope entry currently exists", () => {
    const create = {
      action: "create" as const,
      scope: "user" as const,
      name: "new-server",
      definition: { type: "stdio" as const, command: "server" },
    };
    const preview = planMcpCliOperation(create);
    expect(preview.preview.summary).toContain("user");
    expect(() => planMcpCliOperation(create, "existing")).toThrow("already exists");
    expect(() => planMcpCliOperation({
      action: "delete",
      scope: "user",
      name: "missing",
    })).toThrow("no longer exists");
  });

  test("previews a simple replacement but refuses missing or unchanged baselines", () => {
    const original = { type: "stdio" as const, command: "old-server" };
    const operation = {
      action: "replace" as const,
      scope: "user" as const,
      name: "server",
      definition: { type: "stdio" as const, command: "new-server" },
    };
    const plan = planMcpCliOperation(operation, "current", original);
    expect(plan.preview.summary).toContain("Update user");
    expect(plan.preview.warnings[0]).toContain("remove-and-add");
    expect(() => planMcpCliOperation(operation)).toThrow("cannot be safely replaced");
    expect(() => planMcpCliOperation({ ...operation, definition: original }, "current", original))
      .toThrow("No editable MCP fields changed");
  });

  test("only reconstructs CLI-owned definitions with fully representable fields", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-mcp-cli-edit-"));
    const userDir = join(root, ".claude");
    mkdirSync(userDir, { recursive: true });
    writeFileSync(join(root, ".claude.json"), JSON.stringify({
      mcpServers: {
        simple: { command: "npx", args: ["server"] },
        complex: { command: "npx", args: ["server"], env: { TOKEN: "hidden" } },
      },
    }));
    try {
      expect(mcpCliEditableDefinition(userDir, "user", "simple")).toEqual({
        type: "stdio",
        command: "npx",
        args: ["server"],
        url: undefined,
        timeout: undefined,
        alwaysLoad: undefined,
      });
      expect(mcpCliEditableDefinition(userDir, "user", "complex")).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("restores the original definition when adding a replacement fails", async () => {
    const calls: McpCliOperationRequest[] = [];
    const request: Extract<McpCliOperationRequest, { action: "replace" }> = {
      action: "replace",
      scope: "user",
      name: "server",
      definition: { type: "stdio", command: "new-server" },
      originalDefinition: { type: "stdio", command: "old-server" },
      userDir: "/config",
    };
    const result = await runMcpReplacement(request, async (operation) => {
      calls.push(operation);
      if (operation.action === "delete") return { exitCode: 0, stdout: "Removed", stderr: "" };
      if (operation.definition.command === "new-server") {
        return { exitCode: 1, stdout: "", stderr: "Add failed" };
      }
      return { exitCode: 0, stdout: "Restored", stderr: "" };
    });
    expect(calls.map((operation) => operation.action)).toEqual(["delete", "create", "create"]);
    expect(result).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining("previous definition was restored"),
    });
  });
});

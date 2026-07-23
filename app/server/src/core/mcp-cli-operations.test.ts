import { describe, expect, test } from "bun:test";
import {
  mcpCliOperationArgs,
  parseMcpCliOperation,
  planMcpCliOperation,
} from "./mcp-cli-operations";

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
});

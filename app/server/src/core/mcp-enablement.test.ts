import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { applyMcpSettingsToggle, planMcpSettingsToggle } from "./mcp-enablement";

let root = "";
let userDir = "";
let projectDir = "";

function writeJSON(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ccstack-mcp-enablement-"));
  userDir = join(root, ".claude");
  projectDir = join(root, "project");
  mkdirSync(userDir, { recursive: true });
  mkdirSync(projectDir, { recursive: true });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("MCP settings enablement", () => {
  test("disables globally without replacing unrelated settings or deny rules", () => {
    const path = join(userDir, "settings.json");
    writeJSON(path, {
      model: "sonnet",
      deniedMcpServers: [{ serverUrl: "https://blocked.example/*" }],
    });
    const operation = { name: "github", registeredName: "github", enabled: false };
    const plan = planMcpSettingsToggle(userDir, undefined, operation);
    expect(applyMcpSettingsToggle(userDir, undefined, operation, plan.preview.fingerprint).status).toBe("applied");
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
      model: "sonnet",
      deniedMcpServers: [
        { serverUrl: "https://blocked.example/*" },
        { serverName: "github" },
      ],
    });
  });

  test("enables a plugin for one project by removing only its registered-name deny", () => {
    const path = join(projectDir, ".claude", "settings.local.json");
    writeJSON(path, {
      deniedMcpServers: [
        { serverName: "plugin:catalog@official:tools" },
        { serverName: "other" },
      ],
    });
    const operation = {
      name: "tools",
      registeredName: "plugin:catalog@official:tools",
      enabled: true,
    };
    const plan = planMcpSettingsToggle(userDir, projectDir, operation);
    expect(applyMcpSettingsToggle(userDir, projectDir, operation, plan.preview.fingerprint).status).toBe("applied");
    expect(JSON.parse(readFileSync(path, "utf8")).deniedMcpServers).toEqual([{ serverName: "other" }]);
  });

  test("returns a conflict when settings change after preview", () => {
    const path = join(userDir, "settings.json");
    writeJSON(path, { model: "sonnet" });
    const operation = { name: "github", registeredName: "github", enabled: false };
    const plan = planMcpSettingsToggle(userDir, undefined, operation);
    writeJSON(path, { model: "opus" });
    expect(applyMcpSettingsToggle(userDir, undefined, operation, plan.preview.fingerprint).status).toBe("conflict");
  });
});

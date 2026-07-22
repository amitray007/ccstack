import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { applyAgentStateDiff, computeAgentStateDiff } from "./agent-controls";

describe("agent state controls", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  test("adds and removes only the selected Agent(name) deny rules", () => {
    const dir = mkdtempSync(join(tmpdir(), "ccstack-agent-state-"));
    dirs.push(dir);
    const path = join(dir, "settings.json");
    writeFileSync(path, '{\n  "permissions": { "deny": ["Bash(rm *)"] },\n  "theme": "dark"\n}\n');
    const disable = computeAgentStateDiff({
      target: { scope: "user", scopeDir: dir }, agentNames: ["reviewer"], enabled: false, summary: "Disable reviewer",
    });
    expect(applyAgentStateDiff(disable).status).toBe("applied");
    expect(JSON.parse(readFileSync(path, "utf8")).permissions.deny).toEqual(["Bash(rm *)", "Agent(reviewer)"]);
    const enable = computeAgentStateDiff({
      target: { scope: "user", scopeDir: dir }, agentNames: ["reviewer"], enabled: true, summary: "Enable reviewer",
    });
    expect(applyAgentStateDiff(enable).status).toBe("applied");
    expect(JSON.parse(readFileSync(path, "utf8")).permissions.deny).toEqual(["Bash(rm *)"]);
  });
});

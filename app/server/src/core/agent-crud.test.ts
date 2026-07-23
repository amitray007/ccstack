import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyAgentDiff,
  computeRenameAgentDiff,
  validateAgentContent,
} from "./agent-crud";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-agent-rename-"));
  const agentsDir = join(root, "agents");
  mkdirSync(agentsDir);
  const agentPath = join(agentsDir, "reviewer.md");
  writeFileSync(agentPath, `---
name: reviewer
description: "Reviews code"
model: inherit
unknown-field: keep
---

# Reviewer
`);
  return { agentsDir, agentPath };
}

describe("agent rename", () => {
  test("rewrites only the identity line and applies through the shared conflict-safe diff", () => {
    const { agentsDir, agentPath } = fixture();
    const before = readFileSync(agentPath, "utf8");
    const diff = computeRenameAgentDiff({
      agentsDir,
      agentPath,
      oldName: "reviewer",
      newName: "api-reviewer",
    });
    expect(diff.files).toHaveLength(1);
    expect(diff.files[0]?.before).toBe(before);
    expect(diff.files[0]?.after).toBe(before.replace("name: reviewer", "name: api-reviewer"));
    expect(applyAgentDiff(diff).status).toBe("applied");
    expect(validateAgentContent(readFileSync(agentPath, "utf8")).name).toBe("api-reviewer");
  });

  test("rejects traversal names and a stale old identity", () => {
    const { agentsDir, agentPath } = fixture();
    expect(() => computeRenameAgentDiff({
      agentsDir,
      agentPath,
      oldName: "reviewer",
      newName: "../escape",
    })).toThrow("lowercase letters");
    expect(() => computeRenameAgentDiff({
      agentsDir,
      agentPath,
      oldName: "not-reviewer",
      newName: "api-reviewer",
    })).toThrow("identity changed");
  });
});

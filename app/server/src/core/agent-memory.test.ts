import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_MEMORY_PREVIEW_LIMIT,
  listAgentMemory,
  readAgentMemoryContent,
} from "./agent-memory";
import { listAgents } from "./agents";
import { buildSettingsSources } from "./settings-sources";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-agent-memory-"));
  const userDir = join(root, "user");
  const projectDir = join(root, "project");
  mkdirSync(join(userDir, "agents"), { recursive: true });
  mkdirSync(join(projectDir, ".claude", "agents"), { recursive: true });
  return { root, userDir, projectDir };
}

function agent(path: string, name: string, memory: "user" | "project" | "local") {
  writeFileSync(path, `---\nname: ${name}\ndescription: ${name} agent\nmemory: ${memory}\n---\n# ${name}\n`);
}

function agents(userDir: string, projectDir: string) {
  const settingsSources = buildSettingsSources({ userDir, projectDir });
  return listAgents({ userDir, projectDir, settingsSources });
}

describe("agent memory inventory", () => {
  test("separates project and local records and diagnoses empty and orphan memory", () => {
    const { userDir, projectDir } = fixture();
    agent(join(projectDir, ".claude", "agents", "researcher.md"), "researcher", "project");
    agent(join(projectDir, ".claude", "agents", "reviewer.md"), "reviewer", "local");
    const projectMemory = join(projectDir, ".claude", "agent-memory", "researcher");
    const orphanMemory = join(projectDir, ".claude", "agent-memory", "removed-agent");
    mkdirSync(projectMemory, { recursive: true });
    mkdirSync(orphanMemory, { recursive: true });
    writeFileSync(join(projectMemory, "MEMORY.md"), "# Learned\n");
    writeFileSync(join(orphanMemory, "notes.md"), "# Old\n");

    const inventory = listAgentMemory({
      userDir,
      projectDir,
      view: "project",
      agents: agents(userDir, projectDir).filter((item) => item.source.kind === "project"),
    });

    expect(inventory.records.map((record) => [record.agentName, record.scope, record.status]))
      .toEqual([
        ["removed-agent", "project", "orphan"],
        ["researcher", "project", "linked"],
        ["reviewer", "local", "empty"],
      ]);
    expect(inventory.records.find((record) => record.agentName === "researcher")?.files[0]?.surface.tier)
      .toBe("RuntimeClaudeWritten");
    expect(inventory.issues.some((issue) => issue.includes("No matching agent definition"))).toBe(true);
  });

  test("uses only global agent memory in the global view", () => {
    const { userDir, projectDir } = fixture();
    agent(join(userDir, "agents", "personal.md"), "personal", "user");
    agent(join(projectDir, ".claude", "agents", "project.md"), "project", "project");
    mkdirSync(join(userDir, "agent-memory", "personal"), { recursive: true });
    writeFileSync(join(userDir, "agent-memory", "personal", "MEMORY.md"), "# Global\n");
    mkdirSync(join(projectDir, ".claude", "agent-memory", "project"), { recursive: true });
    writeFileSync(join(projectDir, ".claude", "agent-memory", "project", "MEMORY.md"), "# Project\n");

    const inventory = listAgentMemory({
      userDir,
      projectDir,
      view: "user",
      agents: agents(userDir, projectDir).filter((item) => item.source.kind !== "project"),
    });
    expect(inventory.records.map((record) => record.agentName)).toEqual(["personal"]);
    expect(inventory.records[0]?.scope).toBe("user");
  });

  test("keeps duplicate agent associations visible instead of choosing an owner", () => {
    const { userDir, projectDir } = fixture();
    agent(join(projectDir, ".claude", "agents", "one.md"), "shared", "project");
    mkdirSync(join(projectDir, ".claude", "agents", "nested"), { recursive: true });
    agent(join(projectDir, ".claude", "agents", "nested", "two.md"), "shared", "project");
    mkdirSync(join(projectDir, ".claude", "agent-memory", "shared"), { recursive: true });
    writeFileSync(join(projectDir, ".claude", "agent-memory", "shared", "MEMORY.md"), "# Shared\n");
    const inventory = listAgentMemory({
      userDir,
      projectDir,
      view: "project",
      agents: agents(userDir, projectDir).filter((item) => item.source.kind === "project"),
    });
    expect(inventory.records[0]?.status).toBe("ambiguous");
    expect(inventory.records[0]?.agents).toHaveLength(2);
  });

  test("caps content previews and never follows symlinked files", () => {
    const { root, userDir, projectDir } = fixture();
    agent(join(projectDir, ".claude", "agents", "large.md"), "large", "project");
    const memoryDir = join(projectDir, ".claude", "agent-memory", "large");
    mkdirSync(memoryDir, { recursive: true });
    writeFileSync(join(memoryDir, "MEMORY.md"), "x".repeat(AGENT_MEMORY_PREVIEW_LIMIT + 20));
    const outside = join(root, "outside.md");
    writeFileSync(outside, "# Private\n");
    symlinkSync(outside, join(memoryDir, "linked.md"));
    const input = {
      userDir,
      projectDir,
      view: "project",
      agents: agents(userDir, projectDir).filter((item) => item.source.kind === "project"),
    };
    const inventory = listAgentMemory(input);
    const record = inventory.records[0]!;
    expect(record.files.map((file) => file.name)).toEqual(["MEMORY.md"]);
    expect(record.files[0]?.previewLimited).toBe(true);
    const content = readAgentMemoryContent(input, record.files[0]!.id);
    expect(content.truncated).toBe(true);
    expect(Buffer.byteLength(content.content)).toBe(AGENT_MEMORY_PREVIEW_LIMIT);
  });
});

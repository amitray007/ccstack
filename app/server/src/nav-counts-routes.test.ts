import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApp } from "./index";

describe("navigation count summary", () => {
  let workDir: string;
  let userDir: string;
  let projectDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "ccstack-nav-counts-"));
    cpSync(resolve(import.meta.dirname, "../../../fixtures/golden-tree"), workDir, {
      recursive: true,
    });
    userDir = join(workDir, "user/.claude");
    projectDir = join(workDir, "project");
  });

  afterEach(() => rmSync(workDir, { recursive: true, force: true }));

  test("requires a project directory for a project summary", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    expect((await app.request("/api/nav-counts?view=project")).status).toBe(400);
  });

  test("returns bounded global counts that match the public inventories", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const response = await app.request("/api/nav-counts?view=user");
    expect(response.status).toBe(200);
    const summary = await response.json() as {
      counts: Record<string, number>;
      unavailable: string[];
    };

    const [skills, plugins, commands, agents, workflows, mcp, memory, settings] =
      await Promise.all([
        json(app, "/api/skills"),
        json(app, "/api/plugins"),
        json(app, "/api/commands"),
        json(app, "/api/agents"),
        json(app, "/api/workflows"),
        json(app, "/api/mcp?view=user"),
        json(app, "/api/memory?view=user"),
        json(app, "/api/settings?view=user"),
      ]);

    expect(summary.unavailable).toEqual([]);
    expect(summary.counts.Skills).toBe(arrayLength(skills, "skills"));
    expect(summary.counts.Plugins).toBe(
      arrayValue(plugins, "plugins").filter((plugin) =>
        typeof plugin === "object" && plugin !== null && "installed" in plugin && plugin.installed
      ).length,
    );
    expect(summary.counts.Commands).toBe(arrayLength(commands, "commands"));
    expect(summary.counts.Agents).toBe(arrayLength(agents, "agents"));
    expect(summary.counts.Workflows).toBe(arrayLength(workflows, "workflows"));
    expect(summary.counts.MCP).toBe(arrayLength(mcp, "servers"));
    expect(summary.counts.Memory).toBe(arrayLength(memory, "files"));
    expect(summary.counts.Settings).toBe(numberValue(settings, "configuredCount"));
    expect(Object.keys(summary.counts)).toEqual([
      "Skills",
      "Plugins",
      "Commands",
      "Agents",
      "Workflows",
      "MCP",
      "LSP",
      "Monitors",
      "Channels",
      "Hooks",
      "Permissions",
      "Memory",
      "Output styles",
      "Settings",
      "Marketplaces",
      "Worktrees",
    ]);
  });

  test("keeps project definition counts separate from global definitions", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const query = `view=project&projectDir=${encodeURIComponent(projectDir)}`;
    const summary = await json(app, `/api/nav-counts?${query}`) as {
      counts: Record<string, number>;
      unavailable: string[];
    };
    const [skills, commands, agents, workflows] = await Promise.all([
      json(app, `/api/skills?${query}`),
      json(app, `/api/commands?${query}`),
      json(app, `/api/agents?${query}`),
      json(app, `/api/workflows?${query}`),
    ]);

    expect(summary.unavailable).toEqual([]);
    expect(summary.counts.Skills).toBe(arrayLength(skills, "skills"));
    expect(summary.counts.Commands).toBe(arrayLength(commands, "commands"));
    expect(summary.counts.Agents).toBe(arrayLength(agents, "agents"));
    expect(summary.counts.Workflows).toBe(arrayLength(workflows, "workflows"));
  });
});

async function json(app: ReturnType<typeof createApp>, path: string): Promise<unknown> {
  const response = await app.request(path);
  expect(response.status).toBe(200);
  return await response.json();
}

function arrayValue(value: unknown, key: string): unknown[] {
  if (typeof value !== "object" || value === null || !(key in value)) return [];
  const entry = (value as Record<string, unknown>)[key];
  return Array.isArray(entry) ? entry : [];
}

function arrayLength(value: unknown, key: string): number {
  return arrayValue(value, key).length;
}

function numberValue(value: unknown, key: string): number {
  if (typeof value !== "object" || value === null || !(key in value)) return 0;
  const entry = (value as Record<string, unknown>)[key];
  return typeof entry === "number" ? entry : 0;
}

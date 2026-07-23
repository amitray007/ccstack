import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApp } from "./index";

describe("Agent memory HTTP surface", () => {
  let workDir: string;
  let userDir: string;
  let projectDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "ccstack-agent-memory-http-"));
    cpSync(resolve(import.meta.dirname, "../../../fixtures/golden-tree"), workDir, { recursive: true });
    userDir = join(workDir, "user/.claude");
    projectDir = join(workDir, "project");
  });

  afterEach(() => rmSync(workDir, { recursive: true, force: true }));

  test("keeps global and project-local inventories separate", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const globalResponse = await app.request("/api/agent-memory?view=user");
    const projectResponse = await app.request(
      `/api/agent-memory?view=project&projectDir=${encodeURIComponent(projectDir)}`,
    );
    expect(globalResponse.status).toBe(200);
    expect(projectResponse.status).toBe(200);
    const global = await globalResponse.json() as {
      records: Array<{ agentName: string; scope: string }>;
    };
    const project = await projectResponse.json() as {
      records: Array<{ agentName: string; scope: string }>;
    };
    expect(global.records.map((record) => `${record.scope}:${record.agentName}`))
      .toEqual(["user:some-agent"]);
    expect(project.records.map((record) => `${record.scope}:${record.agentName}`))
      .toEqual(["project:proj-agent", "local:local-agent"]);
  });

  test("requires a project directory for project inventory", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    expect((await app.request("/api/agent-memory?view=project")).status).toBe(400);
  });

  test("reads content only through a freshly discovered runtime id", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const inventory = await (await app.request("/api/agent-memory?view=user")).json() as {
      records: Array<{ files: Array<{ id: string; surface: { tier: string } }> }>;
    };
    const file = inventory.records[0]!.files[0]!;
    expect(file.surface.tier).toBe("RuntimeClaudeWritten");
    const response = await app.request(`/api/agent-memory/${encodeURIComponent(file.id)}/content?view=user`);
    expect(response.status).toBe(200);
    const content = await response.json() as {
      content: string;
      truncated: boolean;
      changedDuringRead: boolean;
    };
    expect(content.content).toContain("# Memory");
    expect(content.truncated).toBe(false);
    expect(content.changedDuringRead).toBe(false);
    expect((await app.request(`/api/agent-memory/${encodeURIComponent("/etc/passwd")}/content?view=user`)).status)
      .toBe(404);
  });

  test("cannot route runtime memory through the editable instruction mutation API", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const inventory = await (await app.request("/api/agent-memory?view=user")).json() as {
      records: Array<{ files: Array<{ id: string }> }>;
    };
    const id = inventory.records[0]!.files[0]!.id;
    const response = await app.request("/api/memory/operations/preview?view=user", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "update", id, content: "# Changed\n" }),
    });
    expect(response.status).toBe(400);
  });

  test("returns source and a bounded recursive import preview without changing instructions", async () => {
    const sourcePath = join(projectDir, "CLAUDE.md");
    const original = "# Project instructions\n";
    writeFileSync(sourcePath, original);
    writeFileSync(join(projectDir, "shared.md"), "Imported guidance.\n");
    writeFileSync(sourcePath, `${original}\n@shared.md\n`);
    const before = readFileSync(sourcePath, "utf8");
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const query = `view=project&projectDir=${encodeURIComponent(projectDir)}`;
    const inventory = await (await app.request(`/api/memory?${query}`)).json() as {
      files: Array<{ id: string; path: string }>;
    };
    const item = inventory.files.find((file) => file.path === sourcePath)!;
    const response = await app.request(`/api/memory/${encodeURIComponent(item.id)}/content?${query}`);
    expect(response.status).toBe(200);
    const body = await response.json() as {
      content: string;
      resolution: {
        source: string;
        expanded: string;
        imports: Array<{
          sourcePath: string;
          raw: string;
          requestedPath: string;
          targetPath: string;
          depth: number;
          status: string;
        }>;
      };
    };
    expect(body.content).toBe(before);
    expect(body.resolution.source).toBe(before);
    expect(body.resolution.expanded).toContain("Imported guidance.");
    expect(body.resolution.imports).toContainEqual({
      sourcePath,
      raw: "@shared.md",
      requestedPath: "shared.md",
      targetPath: join(projectDir, "shared.md"),
      depth: 1,
      status: "expanded",
    });
    expect(readFileSync(sourcePath, "utf8")).toBe(before);
  });

  test("returns a directory-specific effective stack without exposing mutable approval storage", async () => {
    const nestedDir = join(projectDir, "src", "feature");
    mkdirSync(nestedDir, { recursive: true });
    writeFileSync(join(projectDir, "CLAUDE.md"), "# Root instructions\n");
    cpSync(join(projectDir, "CLAUDE.md"), join(projectDir, "shared-memory.md"));
    writeFileSync(join(projectDir, "CLAUDE.md"), "# Root instructions\n@shared-memory.md\n");
    cpSync(join(projectDir, "CLAUDE.md"), join(projectDir, "src", "CLAUDE.md"));
    cpSync(join(projectDir, "CLAUDE.md"), join(nestedDir, "CLAUDE.local.md"));
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const query = new URLSearchParams({
      view: "project",
      projectDir,
      directory: "src/feature",
    });
    const response = await app.request(`/api/memory/effective?${query}`);
    expect(response.status).toBe(200);
    const body = await response.json() as {
      directory: string;
      startup: Array<{ path?: string; content: string }>;
      approval: { source: string };
    };
    expect(body.directory).toBe(realpathSync(nestedDir));
    expect(body.startup.some((block) => block.path === join(realpathSync(projectDir), "CLAUDE.md"))).toBe(true);
    expect(body.approval.source).toBe("~/.claude.json (read-only)");
  });
});

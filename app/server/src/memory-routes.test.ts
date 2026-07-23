import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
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
});

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "./index";

const workflow = (name: string, description: string) => `export const meta = {
  name: ${JSON.stringify(name)},
  description: ${JSON.stringify(description)},
  phases: [{ title: 'Run' }],
}
return await agent('run')
`;

describe("Workflows HTTP surface", () => {
  let workDir: string;
  let userDir: string;
  let projectDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "ccstack-workflows-http-"));
    cpSync(resolve(import.meta.dirname, "../../../fixtures/golden-tree"), workDir, { recursive: true });
    userDir = join(workDir, "user/.claude");
    projectDir = join(workDir, "project");
    mkdirSync(join(userDir, "workflows"), { recursive: true });
    mkdirSync(join(projectDir, ".claude", "workflows"), { recursive: true });
    writeFileSync(join(userDir, "workflows", "personal.js"), workflow("personal-review", "Review personal work."));
    writeFileSync(join(projectDir, ".claude", "workflows", "project.js"), workflow("project-review", "Review this project."));
  });
  afterEach(() => rmSync(workDir, { recursive: true, force: true }));

  test("separates Global and Project workflow definitions", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const global = await (await app.request("/api/workflows")).json() as { workflows: Array<{ invocationName: string }> };
    const project = await (await app.request(
      `/api/workflows?view=project&projectDir=${encodeURIComponent(projectDir)}`,
    )).json() as { workflows: Array<{ invocationName: string }> };
    expect(global.workflows.map((item) => item.invocationName)).toEqual(["personal-review"]);
    expect(project.workflows.map((item) => item.invocationName)).toEqual(["project-review"]);
  });

  test("reads only a discovered workflow path", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const list = await (await app.request("/api/workflows")).json() as {
      workflows: Array<{ surface: { path: string } }>;
    };
    const response = await app.request(`/api/workflows/${encodeURIComponent(list.workflows[0]!.surface.path)}/content`);
    expect(response.status).toBe(200);
    expect((await response.json() as { content: string }).content).toContain("personal-review");
    expect((await app.request(`/api/workflows/${encodeURIComponent("/etc/passwd")}/content`)).status).toBe(404);
  });

  test("keeps invalid and near-miss files visible as diagnostics", async () => {
    writeFileSync(join(userDir, "workflows", "broken.js"), "export const meta = { name: 'broken' }");
    writeFileSync(join(userDir, "workflows", "almost.ts"), workflow("almost", "Wrong extension."));
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const body = await (await app.request("/api/workflows")).json() as {
      workflows: Array<{ fileName: string; status: string }>;
    };
    expect(body.workflows.find((item) => item.fileName === "broken.js")?.status).toBe("invalid");
    expect(body.workflows.find((item) => item.fileName === "almost.ts")?.status).toBe("near-miss");
  });

  test("shows nested JavaScript as a non-loadable diagnostic", async () => {
    mkdirSync(join(projectDir, ".claude", "workflows", "dev"), { recursive: true });
    writeFileSync(
      join(projectDir, ".claude", "workflows", "dev", "xyz.js"),
      workflow("nested-project", "Nested workflow."),
    );
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const body = await (await app.request(
      `/api/workflows?view=project&projectDir=${encodeURIComponent(projectDir)}`,
    )).json() as { workflows: Array<{ fileName: string; status: string; severity: string; diagnostic?: string }> };
    const nested = body.workflows.find((item) => item.fileName === "xyz.js");
    expect(nested?.status).toBe("nested");
    expect(nested?.severity).toBe("warning");
    expect(nested?.diagnostic).toContain("does not recurse");
  });
});

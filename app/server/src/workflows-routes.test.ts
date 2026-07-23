import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

  test("previews and applies project workflow creation, editing, and deletion", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const projectQuery = `projectDir=${encodeURIComponent(projectDir)}`;
    const createResponse = await app.request(`/api/workflows/create/diff?scope=project&${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "release-review", description: "Coordinate a release." }),
    });
    expect(createResponse.status).toBe(200);
    const preview = await createResponse.json() as {
      operation: Record<string, unknown>;
      filePath: string;
      fingerprint: string;
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    expect(preview.fingerprint.length).toBeGreaterThan(0);
    expect(existsSync(preview.filePath)).toBe(false);

    const createApply = await app.request(`/api/workflows/create/apply?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation: preview.operation, diff: preview.diff }),
    });
    expect(createApply.status).toBe(200);
    expect(existsSync(preview.filePath)).toBe(true);
    const refreshed = await (await app.request(`/api/workflows?view=project&${projectQuery}`)).json() as {
      workflows: Array<{ invocationName: string; surface: { path: string } }>;
    };
    const createdPath = refreshed.workflows.find((item) => item.invocationName === "release-review")!.surface.path;

    const edited = preview.diff.files[0]!.after!.replace(
      "Coordinate a release.",
      "Coordinate a careful release.",
    );
    const editPreviewResponse = await app.request(
      `/api/workflows/${encodeURIComponent(createdPath)}/content/diff?${projectQuery}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: edited }),
      },
    );
    expect(editPreviewResponse.status).toBe(200);
    const editPreview = await editPreviewResponse.json() as {
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    const editApply = await app.request(
      `/api/workflows/${encodeURIComponent(createdPath)}/content/apply?${projectQuery}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff: editPreview.diff }),
      },
    );
    expect(editApply.status).toBe(200);
    expect(readFileSync(preview.filePath, "utf8")).toContain("careful release");

    const deletePreviewResponse = await app.request(
      `/api/workflows/${encodeURIComponent(createdPath)}/delete/diff?${projectQuery}`,
      { method: "POST" },
    );
    expect(deletePreviewResponse.status).toBe(200);
    const deletePreview = await deletePreviewResponse.json() as {
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    const deleteApply = await app.request(
      `/api/workflows/${encodeURIComponent(createdPath)}/delete/apply?${projectQuery}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff: deletePreview.diff }),
      },
    );
    expect(deleteApply.status).toBe(200);
    expect(existsSync(preview.filePath)).toBe(false);
  });

  test("rejects invalid content, duplicate identities, and forged workflow targets", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const projectQuery = `projectDir=${encodeURIComponent(projectDir)}`;
    const path = join(projectDir, ".claude", "workflows", "project.js");

    const invalid = await app.request(`/api/workflows/${encodeURIComponent(path)}/content/diff?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "export const meta = { name: getName(), description: 'x' }" }),
    });
    expect(invalid.status).toBe(400);

    writeFileSync(join(projectDir, ".claude", "workflows", "other.js"), workflow("other", "Other."));
    const duplicate = await app.request(`/api/workflows/${encodeURIComponent(path)}/content/diff?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: workflow("other", "Collision.") }),
    });
    expect(duplicate.status).toBe(409);

    const validPreview = await app.request(`/api/workflows/${encodeURIComponent(path)}/content/diff?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: workflow("project-review", "Edited.") }),
    });
    expect(validPreview.status).toBe(200);
    const { diff } = await validPreview.json() as {
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    diff.files[0]!.path = join(workDir, "forged.js");
    const forged = await app.request(`/api/workflows/${encodeURIComponent(path)}/content/apply?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    expect(forged.status).toBe(400);
    expect(existsSync(join(workDir, "forged.js"))).toBe(false);

    const createPreviewResponse = await app.request(`/api/workflows/create/diff?scope=project&${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "tampered", description: "Reviewed." }),
    });
    const createPreview = await createPreviewResponse.json() as {
      operation: Record<string, unknown>;
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    createPreview.diff.files[0]!.after = "export const meta = { name: getName(), description: 'Tampered.' }";
    const tamperedCreate = await app.request(`/api/workflows/create/apply?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(createPreview),
    });
    expect(tamperedCreate.status).toBe(400);
    expect(existsSync(join(projectDir, ".claude", "workflows", "tampered.js"))).toBe(false);
  });
});

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "./index";

describe("Agents HTTP surface", () => {
  let workDir: string;
  let userDir: string;
  let projectDir: string;
  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "ccstack-agents-http-"));
    cpSync(resolve(import.meta.dirname, "../../../fixtures/golden-tree"), workDir, { recursive: true });
    userDir = join(workDir, "user/.claude");
    projectDir = join(workDir, "project");
  });
  afterEach(() => rmSync(workDir, { recursive: true, force: true }));

  test("separates global definitions from the selected project's agents", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const global = await (await app.request("/api/agents")).json() as { agents: Array<{ invocationName: string }> };
    const project = await (await app.request(`/api/agents?view=project&projectDir=${encodeURIComponent(projectDir)}`)).json() as { agents: Array<{ invocationName: string }> };
    expect(global.agents.map((agent) => agent.invocationName)).toEqual(["deep-agent", "top-level-agent"]);
    expect(project.agents.map((agent) => agent.invocationName)).toEqual(["proj-agent"]);
  });

  test("edits an agent document through dry-run then apply", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const { agents } = await (await app.request("/api/agents")).json() as { agents: Array<{ invocationName: string; surface: { path: string } }> };
    const agent = agents.find((item) => item.invocationName === "top-level-agent")!;
    const original = readFileSync(agent.surface.path, "utf8");
    const next = original.replace("System prompt.", "Updated system prompt.");
    const diffResponse = await app.request(`/api/agents/${encodeURIComponent(agent.surface.path)}/content/diff`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: next }),
    });
    expect(diffResponse.status).toBe(200);
    const { diff } = await diffResponse.json() as { diff: unknown };
    const applyResponse = await app.request(`/api/agents/${encodeURIComponent(agent.surface.path)}/content/apply`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diff }),
    });
    expect(applyResponse.status).toBe(200);
    expect(readFileSync(agent.surface.path, "utf8")).toBe(next);
  });

  test("writes a reversible Agent(name) deny at the selected scope", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const { agents } = await (await app.request("/api/agents")).json() as { agents: Array<{ invocationName: string; surface: { path: string } }> };
    const agent = agents.find((item) => item.invocationName === "deep-agent")!;
    const diffResponse = await app.request(`/api/agents/${encodeURIComponent(agent.surface.path)}/state/diff`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false, scope: "user" }),
    });
    expect(diffResponse.status).toBe(200);
    const { diff } = await diffResponse.json() as { diff: unknown };
    const applyResponse = await app.request(`/api/agents/${encodeURIComponent(agent.surface.path)}/state/apply?scope=user`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diff }),
    });
    expect(applyResponse.status).toBe(200);
    const settings = JSON.parse(readFileSync(join(userDir, "settings.json"), "utf8"));
    expect(settings.permissions.deny).toContain("Agent(deep-agent)");
    const after = await (await app.request("/api/agents")).json() as { agents: Array<{ invocationName: string; disabled: boolean }> };
    expect(after.agents.find((item) => item.invocationName === "deep-agent")?.disabled).toBe(true);
  });

  test("previews and applies project agent creation and deletion", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const projectQuery = `projectDir=${encodeURIComponent(projectDir)}`;
    const createResponse = await app.request(`/api/agents/create/diff?scope=project&${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "release-reviewer", description: "Review release readiness." }),
    });
    expect(createResponse.status).toBe(200);
    const preview = await createResponse.json() as {
      operation: Record<string, unknown>;
      filePath: string;
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    expect(existsSync(preview.filePath)).toBe(false);
    expect(preview.diff.files[0]?.after).toContain("model: inherit");

    const applyResponse = await app.request(`/api/agents/create/apply?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation: preview.operation, diff: preview.diff }),
    });
    expect(applyResponse.status).toBe(200);
    expect(existsSync(preview.filePath)).toBe(true);

    const refreshed = await (await app.request(`/api/agents?view=project&${projectQuery}`)).json() as {
      agents: Array<{ invocationName: string; surface: { path: string } }>;
    };
    const created = refreshed.agents.find((item) => item.invocationName === "release-reviewer")!;
    const deleteResponse = await app.request(
      `/api/agents/${encodeURIComponent(created.surface.path)}/delete/diff?${projectQuery}`,
      { method: "POST" },
    );
    expect(deleteResponse.status).toBe(200);
    const { diff } = await deleteResponse.json() as {
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    expect(diff.files).toHaveLength(1);
    expect(diff.files[0]?.after).toBeUndefined();

    const deleteApply = await app.request(
      `/api/agents/${encodeURIComponent(created.surface.path)}/delete/apply?${projectQuery}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff }),
      },
    );
    expect(deleteApply.status).toBe(200);
    expect(existsSync(preview.filePath)).toBe(false);
  });

  test("renames an agent identity in place with reviewed reference warnings", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const projectQuery = `projectDir=${encodeURIComponent(projectDir)}`;
    const listed = await (await app.request(`/api/agents?view=project&${projectQuery}`)).json() as {
      agents: Array<{ invocationName: string; surface: { path: string } }>;
    };
    const agent = listed.agents.find((item) => item.invocationName === "proj-agent")!;
    const before = readFileSync(agent.surface.path, "utf8");
    const previewResponse = await app.request(
      `/api/agents/${encodeURIComponent(agent.surface.path)}/rename/diff?${projectQuery}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ newName: "project-reviewer" }),
      },
    );
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as {
      operation: Record<string, unknown>;
      warnings: string[];
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    expect(preview.warnings.join(" ")).toContain("not rewritten");
    expect(preview.diff.files[0]?.after).toBe(before.replace("name: proj-agent", "name: project-reviewer"));
    const apply = await app.request(
      `/api/agents/${encodeURIComponent(agent.surface.path)}/rename/apply?${projectQuery}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation: preview.operation, diff: preview.diff }),
      },
    );
    expect(apply.status).toBe(200);
    expect(readFileSync(agent.surface.path, "utf8")).toContain("name: project-reviewer");
    const refreshed = await (await app.request(`/api/agents?view=project&${projectQuery}`)).json() as {
      agents: Array<{ invocationName: string }>;
    };
    expect(refreshed.agents.map((item) => item.invocationName)).toContain("project-reviewer");
  });

  test("rejects invalid names, duplicate identities, tampered creation, and forged deletion", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const projectQuery = `projectDir=${encodeURIComponent(projectDir)}`;
    const invalid = await app.request(`/api/agents/create/diff?scope=project&${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "../escape", description: "Invalid." }),
    });
    expect(invalid.status).toBe(400);

    const duplicate = await app.request(`/api/agents/create/diff?scope=project&${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "proj-agent", description: "Collision." }),
    });
    expect(duplicate.status).toBe(409);

    const previewResponse = await app.request(`/api/agents/create/diff?scope=project&${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "tampered-agent", description: "Reviewed." }),
    });
    const preview = await previewResponse.json() as {
      operation: Record<string, unknown>;
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    preview.diff.files[0]!.after = "---\nname: other-agent\n---\n";
    const tampered = await app.request(`/api/agents/create/apply?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(preview),
    });
    expect(tampered.status).toBe(400);

    const listed = await (await app.request(`/api/agents?view=project&${projectQuery}`)).json() as {
      agents: Array<{ invocationName: string; surface: { path: string } }>;
    };
    const projectAgent = listed.agents.find((item) => item.invocationName === "proj-agent")!;
    const deletePreviewResponse = await app.request(
      `/api/agents/${encodeURIComponent(projectAgent.surface.path)}/delete/diff?${projectQuery}`,
      { method: "POST" },
    );
    const deletePreview = await deletePreviewResponse.json() as {
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    deletePreview.diff.files[0]!.path = join(workDir, "forged.md");
    const forged = await app.request(
      `/api/agents/${encodeURIComponent(projectAgent.surface.path)}/delete/apply?${projectQuery}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(deletePreview),
      },
    );
    expect(forged.status).toBe(400);
    expect(existsSync(projectAgent.surface.path)).toBe(true);
  });

  test("refuses a stale creation review when the target appears concurrently", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const projectQuery = `projectDir=${encodeURIComponent(projectDir)}`;
    const previewResponse = await app.request(`/api/agents/create/diff?scope=project&${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "concurrent-agent", description: "Reviewed." }),
    });
    const preview = await previewResponse.json() as {
      operation: Record<string, unknown>;
      filePath: string;
      diff: { files: Array<{ path: string; before?: string; after?: string }> };
    };
    const concurrent = "---\nname: concurrent-agent\ndescription: Created elsewhere.\n---\n";
    writeFileSync(preview.filePath, concurrent);
    const applyResponse = await app.request(`/api/agents/create/apply?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation: preview.operation, diff: preview.diff }),
    });
    expect(applyResponse.status).toBe(409);
    expect(readFileSync(preview.filePath, "utf8")).toBe(concurrent);
  });
});

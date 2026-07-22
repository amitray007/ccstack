import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "./index";

describe("Commands HTTP surface", () => {
  let workDir: string;
  let userDir: string;
  let projectDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "ccstack-commands-http-"));
    cpSync(resolve(import.meta.dirname, "../../../fixtures/golden-tree"), workDir, { recursive: true });
    userDir = join(workDir, "user/.claude");
    projectDir = join(workDir, "project");
  });

  afterEach(() => rmSync(workDir, { recursive: true, force: true }));

  test("separates global legacy commands from project command files", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const globalRes = await app.request("/api/commands");
    const projectRes = await app.request(`/api/commands?view=project&projectDir=${encodeURIComponent(projectDir)}`);
    expect(globalRes.status).toBe(200);
    expect(projectRes.status).toBe(200);
    const globalBody = await globalRes.json() as { commands: Array<{ invocationName: string }> };
    const projectBody = await projectRes.json() as { commands: Array<{ invocationName: string }> };
    expect(globalBody.commands.map((item) => item.invocationName)).toEqual(["legacy"]);
    expect(projectBody.commands.map((item) => item.invocationName)).toEqual(["dev:pr-sweep"]);
  });

  test("reads and edits a discovered command through dry-run then apply", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const listRes = await app.request("/api/commands");
    const { commands } = await listRes.json() as { commands: Array<{ surface: { path: string }; invocationName: string }> };
    const command = commands.find((item) => item.invocationName === "legacy")!;
    const contentRes = await app.request(`/api/commands/${encodeURIComponent(command.surface.path)}/content`);
    const original = (await contentRes.json() as { content: string }).content;
    const next = `${original}\nEdited through the Commands API.\n`;

    const diffRes = await app.request(`/api/commands/${encodeURIComponent(command.surface.path)}/content/diff`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: next }),
    });
    expect(diffRes.status).toBe(200);
    const { diff } = await diffRes.json() as { diff: { summary: string; files: Array<{ path: string; before?: string; after?: string }> } };
    expect(readFileSync(command.surface.path, "utf8")).toBe(original);

    const applyRes = await app.request(`/api/commands/${encodeURIComponent(command.surface.path)}/content/apply`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diff }),
    });
    expect(applyRes.status).toBe(200);
    expect(readFileSync(command.surface.path, "utf8")).toBe(next);
  });

  test("does not read an arbitrary path supplied as a command id", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const response = await app.request(`/api/commands/${encodeURIComponent("/etc/passwd")}/content`);
    expect(response.status).toBe(404);
  });
});

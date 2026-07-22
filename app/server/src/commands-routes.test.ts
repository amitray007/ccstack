import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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

  test("toggles a namespaced project command through skillOverrides", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const listRes = await app.request(`/api/commands?view=project&projectDir=${encodeURIComponent(projectDir)}`);
    const { commands } = await listRes.json() as { commands: Array<{ surface: { path: string }; invocationName: string }> };
    const command = commands.find((item) => item.invocationName === "dev:pr-sweep")!;

    const diffRes = await app.request(
      `/api/commands/${encodeURIComponent(command.surface.path)}/skill-override/diff?projectDir=${encodeURIComponent(projectDir)}`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope: "project", state: "off" }) },
    );
    expect(diffRes.status).toBe(200);
    const { diff } = await diffRes.json() as { diff: unknown };
    const applyRes = await app.request(
      `/api/commands/${encodeURIComponent(command.surface.path)}/skill-override/apply?projectDir=${encodeURIComponent(projectDir)}&scope=project`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diff }) },
    );
    expect(applyRes.status).toBe(200);
    const settings = JSON.parse(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8"));
    expect(settings.skillOverrides["dev:pr-sweep"]).toBe("off");
  });

  test("disables every command in a source with one reversible diff", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const diffRes = await app.request("/api/command-sources/personal/state/diff", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false, scope: "user" }),
    });
    expect(diffRes.status).toBe(200);
    const { diff, affectedCount } = await diffRes.json() as { diff: unknown; affectedCount: number };
    expect(affectedCount).toBe(1);
    const applyRes = await app.request("/api/command-sources/personal/state/apply?scope=user", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diff }),
    });
    expect(applyRes.status).toBe(200);
    const settings = JSON.parse(readFileSync(join(userDir, "settings.json"), "utf8"));
    expect(settings.skillOverrides.legacy).toBe("off");
  });

  test("deletes a user command only after the returned diff is applied", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const listRes = await app.request("/api/commands");
    const { commands } = await listRes.json() as { commands: Array<{ surface: { path: string }; invocationName: string }> };
    const command = commands.find((item) => item.invocationName === "legacy")!;
    const diffRes = await app.request(`/api/commands/${encodeURIComponent(command.surface.path)}/delete/diff`, { method: "POST" });
    expect(diffRes.status).toBe(200);
    expect(existsSync(command.surface.path)).toBe(true);
    const { diff } = await diffRes.json() as { diff: unknown };
    const applyRes = await app.request(`/api/commands/${encodeURIComponent(command.surface.path)}/delete/apply`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diff }),
    });
    expect(applyRes.status).toBe(200);
    expect(existsSync(command.surface.path)).toBe(false);
    const after = await (await app.request("/api/commands")).json() as { commands: unknown[] };
    expect(after.commands).toHaveLength(0);
  });

  test("creates a namespaced project command at its path-derived location", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const response = await app.request(
      `/api/commands?scope=project&projectDir=${encodeURIComponent(projectDir)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "ops:deploy",
          description: "Deploy with project checks.",
          argumentHint: "[environment]",
        }),
      },
    );
    expect(response.status).toBe(200);
    expect(readFileSync(join(projectDir, ".claude", "commands", "ops", "deploy.md"), "utf8")).toContain(
      "# /ops:deploy",
    );
    const list = await (await app.request(
      `/api/commands?view=project&projectDir=${encodeURIComponent(projectDir)}`,
    )).json() as { commands: Array<{ invocationName: string }> };
    expect(list.commands.map((command) => command.invocationName)).toContain("ops:deploy");
  });

  test("rejects unsafe command names and exact collisions", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const unsafe = await app.request("/api/commands", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "../escape" }),
    });
    expect(unsafe.status).toBe(400);
    const collision = await app.request("/api/commands", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "legacy" }),
    });
    expect(collision.status).toBe(409);
  });
});

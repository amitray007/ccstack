import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./index";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-plugin-routes-"));
  roots.push(root);
  const userDir = join(root, ".claude");
  const pluginRoot = join(userDir, "plugins", "cache", "fixture");
  const records: Record<string, unknown[]> = {};

  for (const [name, dependencies] of [["core", []], ["app", ["core"]]] as const) {
    const id = `${name}@fixture`;
    const installPath = join(pluginRoot, name, "1.0.0");
    mkdirSync(join(installPath, ".claude-plugin"), { recursive: true });
    writeFileSync(join(installPath, ".claude-plugin", "plugin.json"), JSON.stringify({ name, dependencies }));
    records[id] = [{ scope: "user", installPath, version: "1.0.0" }];
  }
  const projectDir = join(root, "projects", "alpha");
  mkdirSync(projectDir, { recursive: true });
  const projectInstallPath = join(pluginRoot, "project-tool", "1.0.0");
  mkdirSync(join(projectInstallPath, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(projectInstallPath, ".claude-plugin", "plugin.json"),
    JSON.stringify({ name: "project-tool", description: "Alpha tools" }),
  );
  records["project-tool@fixture"] = [{
    scope: "project",
    projectPath: projectDir,
    installPath: projectInstallPath,
    version: "1.0.0",
  }];
  mkdirSync(join(userDir, "plugins"), { recursive: true });
  writeFileSync(join(userDir, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: records }));
  writeFileSync(join(userDir, "plugins", "known_marketplaces.json"), JSON.stringify({ fixture: {} }));
  writeFileSync(join(userDir, "settings.json"), JSON.stringify({
    enabledPlugins: { "core@fixture": true, "app@fixture": true, "project-tool@fixture": true },
    unknownSibling: { keep: true },
  }, null, 2));
  return { userDir, projectDir };
}

describe("Plugins HTTP surface", () => {
  test("lists installed plugins with the effective dependency graph", async () => {
    const { userDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const response = await app.request("/api/plugins");
    expect(response.status).toBe(200);
    const body = await response.json() as { plugins: Array<{ id: string; dependencies: string[]; reverseDependents: string[] }> };
    expect(body.plugins).toHaveLength(2);
    expect(body.plugins.find((item) => item.id === "app@fixture")?.dependencies).toEqual(["core@fixture"]);
    expect(body.plugins.find((item) => item.id === "core@fixture")?.reverseDependents).toEqual(["app@fixture"]);
  });

  test("lists each project separately and exposes only that project's installs", async () => {
    const { userDir, projectDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });

    const projectsResponse = await app.request("/api/plugin-projects");
    expect(projectsResponse.status).toBe(200);
    expect(await projectsResponse.json()).toMatchObject({
      projects: [{ dir: projectDir, label: "alpha", installCount: 1 }],
    });

    const response = await app.request(`/api/plugins?projectDir=${encodeURIComponent(projectDir)}`);
    expect(response.status).toBe(200);
    const body = await response.json() as { plugins: Array<{ id: string; winningSource?: string }> };
    expect(body.plugins).toEqual([
      expect.objectContaining({ id: "project-tool@fixture", winningSource: "userSettings" }),
    ]);
  });

  test("a project plugin can be disabled with a project-level override", async () => {
    const { userDir, projectDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const id = encodeURIComponent("project-tool@fixture");
    const projectQuery = `projectDir=${encodeURIComponent(projectDir)}`;

    const previewResponse = await app.request(`/api/plugins/${id}/enablement/diff?${projectQuery}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "disabled", scope: "project" }),
    });
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as { diff: { files: Array<{ path: string; after: string }> } };
    expect(preview.diff.files[0]?.path).toBe(join(projectDir, ".claude", "settings.json"));
    expect(JSON.parse(preview.diff.files[0]!.after).enabledPlugins["project-tool@fixture"]).toBe(false);

    const applyResponse = await app.request(
      `/api/plugins/${id}/enablement/apply?scope=project&${projectQuery}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff: preview.diff }),
      },
    );
    expect(applyResponse.status).toBe(200);
    expect(JSON.parse(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8")))
      .toMatchObject({ enabledPlugins: { "project-tool@fixture": false } });
  });

  test("blocks a depended-on plugin, then offers one complete cascade diff", async () => {
    const { userDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const id = encodeURIComponent("core@fixture");

    const blocked = await app.request(`/api/plugins/${id}/enablement/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "disabled" }),
    });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({
      code: "reverse-dependency",
      dependents: ["app@fixture"],
      closure: ["app@fixture", "core@fixture"],
    });

    const cascade = await app.request(`/api/plugins/${id}/enablement/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "disabled", cascade: true }),
    });
    expect(cascade.status).toBe(200);
    const body = await cascade.json() as { diff: { files: Array<{ after: string }> }; affectedPluginIds: string[] };
    expect(body.affectedPluginIds).toEqual(["app@fixture", "core@fixture"]);
    const after = JSON.parse(body.diff.files[0]!.after);
    expect(after.enabledPlugins).toMatchObject({ "app@fixture": false, "core@fixture": false });
    expect(after.unknownSibling).toEqual({ keep: true });
  });

  test("the apply route rejects a hand-crafted diff that bypasses the dependency guard", async () => {
    const { userDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const path = join(userDir, "settings.json");
    const before = readFileSync(path, "utf8");
    const parsed = JSON.parse(before);
    parsed.enabledPlugins["core@fixture"] = false;
    const after = JSON.stringify(parsed, null, 2);

    const response = await app.request(`/api/plugins/${encodeURIComponent("core@fixture")}/enablement/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff: { summary: "unsafe", files: [{ path, before, after }] } }),
    });
    expect(response.status).toBe(409);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  test("the apply route also rejects hand-crafted enabling with a disabled dependency", async () => {
    const { userDir } = fixture();
    const path = join(userDir, "settings.json");
    const disabled = JSON.parse(readFileSync(path, "utf8"));
    disabled.enabledPlugins["core@fixture"] = false;
    disabled.enabledPlugins["app@fixture"] = false;
    writeFileSync(path, JSON.stringify(disabled, null, 2));
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const before = readFileSync(path, "utf8");
    const enabled = JSON.parse(before);
    enabled.enabledPlugins["app@fixture"] = true;

    const response = await app.request(`/api/plugins/${encodeURIComponent("app@fixture")}/enablement/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diff: { summary: "unsafe", files: [{ path, before, after: JSON.stringify(enabled, null, 2) }] },
      }),
    });
    expect(response.status).toBe(409);
    expect(readFileSync(path, "utf8")).toBe(before);
  });
});

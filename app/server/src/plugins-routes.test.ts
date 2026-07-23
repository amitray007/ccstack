import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./index";
import type { PluginOperationRequest } from "./core/plugin-operations";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-plugin-routes-"));
  roots.push(root);
  const userDir = join(root, ".claude");
  const pluginRoot = join(userDir, "plugins", "cache", "fixture");
  const marketplaceRoot = join(userDir, "plugins", "marketplaces", "fixture");
  const records: Record<string, unknown[]> = {};

  for (const [name, dependencies] of [["core", []], ["app", ["core"]]] as const) {
    const id = `${name}@fixture`;
    const installPath = join(pluginRoot, name, "1.0.0");
    mkdirSync(join(installPath, ".claude-plugin"), { recursive: true });
    writeFileSync(join(installPath, ".claude-plugin", "plugin.json"), JSON.stringify({
      name,
      dependencies,
      ...(name === "core"
        ? {
            commands: [{
              name: "inline-check",
              content: "# Inline check\n",
              description: "Check inline declarations",
            }],
          }
        : {}),
    }));
    records[id] = [{ scope: "user", installPath, version: "1.0.0" }];
  }
  const projectDir = join(root, "projects", "alpha");
  mkdirSync(projectDir, { recursive: true });
  const projectInstallPath = join(pluginRoot, "project-tool", "1.0.0");
  mkdirSync(join(projectInstallPath, ".claude-plugin"), { recursive: true });
  mkdirSync(join(projectInstallPath, "skills", "project-skill"), { recursive: true });
  mkdirSync(join(projectInstallPath, "commands"), { recursive: true });
  mkdirSync(join(projectInstallPath, "agents"), { recursive: true });
  writeFileSync(
    join(projectInstallPath, ".claude-plugin", "plugin.json"),
    JSON.stringify({ name: "project-tool", description: "Alpha tools" }),
  );
  writeFileSync(
    join(projectInstallPath, "skills", "project-skill", "SKILL.md"),
    "---\nname: project-skill\ndescription: Project plugin skill\n---\n# Project skill\n",
  );
  writeFileSync(
    join(projectInstallPath, "commands", "project-command.md"),
    "---\ndescription: Project plugin command\n---\n# Project command\n",
  );
  writeFileSync(
    join(projectInstallPath, "agents", "project-agent.md"),
    "---\nname: project-agent\ndescription: Project plugin agent\n---\n# Project agent\n",
  );
  records["project-tool@fixture"] = [{
    scope: "project",
    projectPath: projectDir,
    installPath: projectInstallPath,
    version: "1.0.0",
  }];
  mkdirSync(join(userDir, "plugins"), { recursive: true });
  mkdirSync(join(marketplaceRoot, ".claude-plugin"), { recursive: true });
  writeFileSync(join(userDir, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: records }));
  writeFileSync(join(userDir, "plugins", "known_marketplaces.json"), JSON.stringify({
    fixture: {
      source: { source: "github", repo: "example/fixture" },
      installLocation: marketplaceRoot,
      lastUpdated: "2026-07-22T00:00:00Z",
    },
  }));
  writeFileSync(join(marketplaceRoot, ".claude-plugin", "marketplace.json"), JSON.stringify({
    name: "fixture",
    plugins: [
      { name: "core", description: "Core fixture", source: "./core" },
      { name: "app", description: "App fixture", source: "./app" },
      { name: "project-tool", description: "Alpha tools", source: "./project-tool" },
      { name: "new-tool", displayName: "New Tool", description: "Ready to install", version: "1.4.0", category: "development", source: "./new-tool" },
    ],
  }));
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

  test("lists registered marketplace plugins separately from installed plugins", async () => {
    const { userDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const response = await app.request("/api/plugin-catalog");
    expect(response.status).toBe(200);
    const body = await response.json() as { plugins: Array<{ id: string; installedScopes: unknown[] }> };
    expect(body.plugins.find((item) => item.id === "new-tool@fixture")).toMatchObject({
      installedScopes: [],
    });
    expect(body.plugins.find((item) => item.id === "app@fixture")?.installedScopes).toEqual([
      { scope: "user" },
    ]);
  });

  test("exposes only the selected project's installs", async () => {
    const { userDir, projectDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });

    const response = await app.request(`/api/plugins?projectDir=${encodeURIComponent(projectDir)}`);
    expect(response.status).toBe(200);
    const body = await response.json() as { plugins: Array<{ id: string; winningSource?: string }> };
    expect(body.plugins).toEqual([
      expect.objectContaining({ id: "project-tool@fixture", winningSource: "userSettings" }),
    ]);
  });

  test("lists exact plugin components and keeps a selected project component reachable", async () => {
    const { userDir, projectDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const id = encodeURIComponent("project-tool@fixture");
    const projectQuery = `projectDir=${encodeURIComponent(projectDir)}`;

    const response = await app.request(`/api/plugins/${id}/components?${projectQuery}`);
    expect(response.status).toBe(200);
    const inventory = await response.json() as {
      counts: { skills: number; commands: number; agents: number };
      components: Array<{
        kind: string;
        label: string;
        destination: { status: string; selection?: { value: string } };
      }>;
    };
    expect(inventory.counts).toMatchObject({ skills: 1, commands: 1, agents: 1 });
    expect(inventory.components.map((component) => [component.kind, component.label])).toEqual([
      ["skills", "project-tool:project-skill"],
      ["commands", "project-tool:project-command"],
      ["agents", "project-tool:project-agent"],
    ]);

    for (const [surface, kind] of [["skills", "skills"], ["commands", "commands"], ["agents", "agents"]] as const) {
      const selected = inventory.components.find((component) => component.kind === kind)!;
      const listed = await (await app.request(
        `/api/${surface}?view=project&includePluginId=${id}&${projectQuery}`,
      )).json() as Record<string, Array<{ surface: { path: string } }>>;
      expect(listed[surface]?.some((item) =>
        item.surface.path === selected.destination.selection?.value)).toBe(true);
    }
  });

  test("adopts a project plugin skill through a reviewed, scope-native owned copy", async () => {
    const { userDir, projectDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const query = `view=project&projectDir=${encodeURIComponent(projectDir)}`;
    const source = join(
      userDir,
      "plugins",
      "cache",
      "fixture",
      "project-tool",
      "1.0.0",
      "skills",
      "project-skill",
      "SKILL.md",
    );
    const sourceBefore = readFileSync(source, "utf8");
    const operation = {
      action: "adopt",
      component: {
        pluginId: "project-tool@fixture",
        kind: "skills",
        label: "project-tool:project-skill",
      },
    };
    const previewResponse = await app.request(
      `/api/plugin-owned-copies/operations/preview?${query}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(operation),
      },
    );
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as {
      fingerprint: string;
      newPath: string;
      changes: Array<{ area: string; action: string }>;
    };
    expect(preview.newPath).toBe(
      join(projectDir, ".claude", "skills", "project-tool:project-skill"),
    );
    expect(preview.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "owned", action: "create" }),
      expect.objectContaining({ area: "baseline", action: "create" }),
      expect.objectContaining({ area: "metadata", action: "create" }),
    ]));

    const applyResponse = await app.request(
      `/api/plugin-owned-copies/operations/apply?${query}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...operation, fingerprint: preview.fingerprint }),
      },
    );
    expect(applyResponse.status).toBe(200);
    expect(await applyResponse.json()).toMatchObject({
      status: "applied",
      newPath: preview.newPath,
    });
    expect(readFileSync(join(preview.newPath, "SKILL.md"), "utf8"))
      .toContain("name: project-tool:project-skill");
    expect(readFileSync(source, "utf8")).toBe(sourceBefore);

    const records = await (await app.request(`/api/plugin-owned-copies?${query}`)).json() as {
      records: Array<{ pluginId: string; inspection: { state: string } }>;
    };
    expect(records.records).toEqual([
      expect.objectContaining({
        pluginId: "project-tool@fixture",
        inspection: expect.objectContaining({ state: "clean" }),
      }),
    ]);
  });

  test("materializes an inline plugin command through the reviewed route", async () => {
    const { userDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const operation = {
      action: "adopt",
      component: {
        pluginId: "core@fixture",
        kind: "commands",
        label: "core:inline-check",
      },
    };
    const previewResponse = await app.request(
      "/api/plugin-owned-copies/operations/preview?view=user",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(operation),
      },
    );
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as {
      fingerprint: string;
      newPath: string;
    };
    expect(preview.newPath).toBe(join(userDir, "commands", "core", "inline-check.md"));
    const applyResponse = await app.request(
      "/api/plugin-owned-copies/operations/apply?view=user",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...operation, fingerprint: preview.fingerprint }),
      },
    );
    expect(applyResponse.status).toBe(200);
    expect(readFileSync(preview.newPath, "utf8")).toContain(
      "description: Check inline declarations",
    );
    expect(readFileSync(preview.newPath, "utf8")).toContain("# Inline check");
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

  test("previews an exact install record without invoking Claude", async () => {
    const { userDir } = fixture();
    let calls = 0;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async () => {
        calls += 1;
        return { exitCode: 0, stdout: "unused", stderr: "" };
      },
    });
    const install = installedRecord(userDir, "app@fixture", "user");
    const response = await operationRequest(app, "app@fixture", "preview", {
      action: "update",
      installScope: "user",
      installPath: install.installPath,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      action: "update",
      pluginId: "app@fixture",
      installScope: "user",
      version: "1.0.0",
      installPath: install.installPath,
    });
    expect(calls).toBe(0);
  });

  test("updates a project install from that project's cwd", async () => {
    const { userDir, projectDir } = fixture();
    let received: PluginOperationRequest | undefined;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async (request) => {
        received = request;
        mutateInstalledRecord(userDir, request.pluginId, request.scope, (record) => ({
          ...record,
          installPath: String(record.installPath).replace("1.0.0", "2.0.0"),
          version: "2.0.0",
        }));
        return { exitCode: 0, stdout: "Updated 1.0.0 to 2.0.0", stderr: "" };
      },
    });
    const install = installedRecord(userDir, "project-tool@fixture", "project");
    const previewResponse = await operationRequest(app, "project-tool@fixture", "preview", {
      action: "update",
      installScope: "project",
      installPath: install.installPath,
    }, projectDir);
    const preview = await previewResponse.json() as { fingerprint: string };
    const applyResponse = await operationRequest(app, "project-tool@fixture", "apply", {
      action: "update",
      installScope: "project",
      installPath: install.installPath,
      fingerprint: preview.fingerprint,
    }, projectDir);
    expect(applyResponse.status).toBe(200);
    expect(received).toMatchObject({
      action: "update",
      pluginId: "project-tool@fixture",
      scope: "project",
      projectDir,
      userDir,
    });
    expect(await applyResponse.json()).toMatchObject({ changed: true });
  });

  test("uninstalls without pruning and keeps data unless explicitly cleared", async () => {
    const { userDir } = fixture();
    let received: PluginOperationRequest | undefined;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async (request) => {
        received = request;
        removeInstalledRecord(userDir, request.pluginId, request.scope);
        return { exitCode: 0, stdout: "Uninstalled", stderr: "" };
      },
    });
    const install = installedRecord(userDir, "app@fixture", "user");
    const previewResponse = await operationRequest(app, "app@fixture", "preview", {
      action: "uninstall",
      installScope: "user",
      installPath: install.installPath,
    });
    const preview = await previewResponse.json() as { fingerprint: string };
    const applyResponse = await operationRequest(app, "app@fixture", "apply", {
      action: "uninstall",
      installScope: "user",
      installPath: install.installPath,
      fingerprint: preview.fingerprint,
    });
    expect(applyResponse.status).toBe(200);
    expect(received).toMatchObject({ action: "uninstall", keepData: true, scope: "user" });
  });

  test("blocks uninstalling a plugin that installed dependents still require", async () => {
    const { userDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const install = installedRecord(userDir, "core@fixture", "user");
    const response = await operationRequest(app, "core@fixture", "preview", {
      action: "uninstall",
      installScope: "user",
      installPath: install.installPath,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "reverse-dependency",
      dependents: ["app@fixture"],
    });
  });

  test("rejects stale confirmations and project scope mismatches", async () => {
    const { userDir, projectDir } = fixture();
    let calls = 0;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async () => {
        calls += 1;
        return { exitCode: 0, stdout: "unused", stderr: "" };
      },
    });
    const userInstall = installedRecord(userDir, "app@fixture", "user");
    const mismatch = await operationRequest(app, "app@fixture", "preview", {
      action: "update",
      installScope: "user",
      installPath: userInstall.installPath,
    }, projectDir);
    expect(mismatch.status).toBe(400);

    const stale = await operationRequest(app, "app@fixture", "apply", {
      action: "update",
      installScope: "user",
      installPath: userInstall.installPath,
      fingerprint: "stale",
    });
    expect(stale.status).toBe(409);
    expect(calls).toBe(0);
  });

  test("binds a confirmation fingerprint to the reviewed action", async () => {
    const { userDir } = fixture();
    let calls = 0;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async () => {
        calls += 1;
        return { exitCode: 0, stdout: "unused", stderr: "" };
      },
    });
    const install = installedRecord(userDir, "app@fixture", "user");
    const previewResponse = await operationRequest(app, "app@fixture", "preview", {
      action: "update",
      installScope: "user",
      installPath: install.installPath,
    });
    const preview = await previewResponse.json() as { fingerprint: string };
    const response = await operationRequest(app, "app@fixture", "apply", {
      action: "uninstall",
      installScope: "user",
      installPath: install.installPath,
      fingerprint: preview.fingerprint,
    });
    expect(response.status).toBe(409);
    expect(calls).toBe(0);
  });

  test("does not claim uninstall success when Claude leaves the registry unchanged", async () => {
    const { userDir } = fixture();
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async () => ({ exitCode: 0, stdout: "Uninstalled", stderr: "" }),
    });
    const install = installedRecord(userDir, "app@fixture", "user");
    const previewResponse = await operationRequest(app, "app@fixture", "preview", {
      action: "uninstall",
      installScope: "user",
      installPath: install.installPath,
    });
    const preview = await previewResponse.json() as { fingerprint: string };
    const response = await operationRequest(app, "app@fixture", "apply", {
      action: "uninstall",
      installScope: "user",
      installPath: install.installPath,
      fingerprint: preview.fingerprint,
    });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("did not confirm") });
  });

  test("allows managed updates but rejects managed uninstall before invoking Claude", async () => {
    const { userDir } = fixture();
    mutateInstalledRecord(userDir, "app@fixture", "user", (record) => ({ ...record, scope: "managed" }));
    let calls = 0;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async () => {
        calls += 1;
        return { exitCode: 0, stdout: "unused", stderr: "" };
      },
    });
    const install = installedRecord(userDir, "app@fixture", "managed");
    const update = await operationRequest(app, "app@fixture", "preview", {
      action: "update",
      installScope: "managed",
      installPath: install.installPath,
    });
    expect(update.status).toBe(200);

    const uninstall = await operationRequest(app, "app@fixture", "preview", {
      action: "uninstall",
      installScope: "managed",
      installPath: install.installPath,
    });
    expect(uninstall.status).toBe(400);
    expect(await uninstall.json()).toMatchObject({ error: expect.stringContaining("Managed") });
    expect(calls).toBe(0);
  });

  test("previews and installs a catalog plugin into user scope", async () => {
    const { userDir } = fixture();
    let received: PluginOperationRequest | undefined;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async (request) => {
        received = request;
        addInstalledRecord(userDir, request.pluginId, {
          scope: request.scope,
          installPath: join(userDir, "plugins", "cache", "fixture", "new-tool", "1.4.0"),
          version: "1.4.0",
        });
        return { exitCode: 0, stdout: "Installed", stderr: "" };
      },
    });
    const previewResponse = await catalogInstallRequest(app, "new-tool@fixture", "preview", {
      installScope: "user",
    });
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as { fingerprint: string };
    expect(preview).toMatchObject({
      action: "install",
      pluginId: "new-tool@fixture",
      marketplaceSource: "github: example/fixture",
      installScope: "user",
      version: "1.4.0",
    });

    const applyResponse = await catalogInstallRequest(app, "new-tool@fixture", "apply", {
      installScope: "user",
      fingerprint: preview.fingerprint,
    });
    expect(applyResponse.status).toBe(200);
    expect(received).toMatchObject({
      action: "install",
      pluginId: "new-tool@fixture",
      scope: "user",
      userDir,
    });
  });

  test("installs project and local plugins only from the selected project cwd", async () => {
    const { userDir, projectDir } = fixture();
    let received: PluginOperationRequest | undefined;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async (request) => {
        received = request;
        addInstalledRecord(userDir, request.pluginId, {
          scope: request.scope,
          projectPath: request.projectDir,
          installPath: join(userDir, "plugins", "cache", "fixture", "new-tool", "1.4.0"),
          version: "1.4.0",
        });
        return { exitCode: 0, stdout: "Installed", stderr: "" };
      },
    });
    const previewResponse = await catalogInstallRequest(app, "new-tool@fixture", "preview", {
      installScope: "local",
    }, projectDir);
    const preview = await previewResponse.json() as { fingerprint: string };
    const applyResponse = await catalogInstallRequest(app, "new-tool@fixture", "apply", {
      installScope: "local",
      fingerprint: preview.fingerprint,
    }, projectDir);
    expect(applyResponse.status).toBe(200);
    expect(received).toMatchObject({ scope: "local", projectDir });

    const crossScope = await catalogInstallRequest(app, "new-tool@fixture", "preview", {
      installScope: "user",
    }, projectDir);
    expect(crossScope.status).toBe(400);
  });

  test("rejects catalog installs that already exist in the exact scope", async () => {
    const { userDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir });
    const response = await catalogInstallRequest(app, "app@fixture", "preview", {
      installScope: "user",
    });
    expect(response.status).toBe(409);
  });

  test("does not claim install success when Claude leaves the registry unchanged", async () => {
    const { userDir } = fixture();
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      runPluginOperation: async () => ({ exitCode: 0, stdout: "Installed", stderr: "" }),
    });
    const previewResponse = await catalogInstallRequest(app, "new-tool@fixture", "preview", {
      installScope: "user",
    });
    const preview = await previewResponse.json() as { fingerprint: string };
    const response = await catalogInstallRequest(app, "new-tool@fixture", "apply", {
      installScope: "user",
      fingerprint: preview.fingerprint,
    });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("did not confirm") });
  });
});

function installedFilePath(userDir: string) {
  return join(userDir, "plugins", "installed_plugins.json");
}

function installedRecord(userDir: string, pluginId: string, scope: string) {
  const file = JSON.parse(readFileSync(installedFilePath(userDir), "utf8"));
  return file.plugins[pluginId].find((record: { scope: string }) => record.scope === scope) as {
    scope: string;
    installPath: string;
    version: string;
    projectPath?: string;
  };
}

function mutateInstalledRecord(
  userDir: string,
  pluginId: string,
  scope: string,
  mutate: (record: Record<string, unknown>) => Record<string, unknown>,
) {
  const path = installedFilePath(userDir);
  const file = JSON.parse(readFileSync(path, "utf8"));
  file.plugins[pluginId] = file.plugins[pluginId].map((record: Record<string, unknown>) =>
    record.scope === scope ? mutate(record) : record,
  );
  writeFileSync(path, JSON.stringify(file));
}

function removeInstalledRecord(userDir: string, pluginId: string, scope: string) {
  const path = installedFilePath(userDir);
  const file = JSON.parse(readFileSync(path, "utf8"));
  file.plugins[pluginId] = file.plugins[pluginId].filter(
    (record: { scope: string }) => record.scope !== scope,
  );
  writeFileSync(path, JSON.stringify(file));
}

function addInstalledRecord(
  userDir: string,
  pluginId: string,
  record: Record<string, unknown>,
) {
  const path = installedFilePath(userDir);
  const file = JSON.parse(readFileSync(path, "utf8"));
  file.plugins[pluginId] = [...(file.plugins[pluginId] ?? []), record];
  writeFileSync(path, JSON.stringify(file));
}

function operationRequest(
  app: ReturnType<typeof createApp>,
  pluginId: string,
  endpoint: "preview" | "apply",
  body: Record<string, unknown>,
  projectDir?: string,
) {
  const query = projectDir ? `?projectDir=${encodeURIComponent(projectDir)}` : "";
  return app.request(`/api/plugins/${encodeURIComponent(pluginId)}/operations/${endpoint}${query}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function catalogInstallRequest(
  app: ReturnType<typeof createApp>,
  pluginId: string,
  endpoint: "preview" | "apply",
  body: Record<string, unknown>,
  projectDir?: string,
) {
  const query = projectDir ? `?projectDir=${encodeURIComponent(projectDir)}` : "";
  return app.request(`/api/plugin-catalog/${encodeURIComponent(pluginId)}/install/${endpoint}${query}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createApp } from "./index";

let root = "";
let userDir = "";
let projectDir = "";

function writeJSON(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ccstack-lsp-http-"));
  userDir = join(root, ".claude");
  projectDir = join(root, "project");
  const marketplace = join(userDir, "plugins", "marketplaces", "fixture");
  const globalInstall = join(userDir, "plugins", "cache", "fixture", "global-lsp", "1.0.0");
  const projectInstall = join(userDir, "plugins", "cache", "fixture", "project-lsp", "1.0.0");
  writeJSON(join(globalInstall, ".claude-plugin", "plugin.json"), { name: "global-lsp" });
  writeJSON(join(projectInstall, ".claude-plugin", "plugin.json"), { name: "project-lsp" });
  writeJSON(join(marketplace, ".claude-plugin", "marketplace.json"), {
    name: "fixture",
    plugins: [
      {
        name: "global-lsp",
        source: "./global-lsp",
        lspServers: {
          global: { command: "global-language-server", extensionToLanguage: { ".global": "global" } },
        },
      },
      {
        name: "project-lsp",
        source: "./project-lsp",
        lspServers: {
          project: {
            command: "project-language-server",
            extensionToLanguage: { ".project": "project" },
            env: { PRIVATE_TOKEN: "must-not-leak" },
          },
        },
      },
    ],
  });
  writeJSON(join(userDir, "plugins", "known_marketplaces.json"), {
    fixture: { source: { source: "github", repo: "example/fixture" }, installLocation: marketplace },
  });
  writeJSON(join(userDir, "plugins", "installed_plugins.json"), {
    version: 2,
    plugins: {
      "global-lsp@fixture": [{ scope: "user", installPath: globalInstall, version: "1.0.0" }],
      "project-lsp@fixture": [{
        scope: "local",
        projectPath: projectDir,
        installPath: projectInstall,
        version: "1.0.0",
      }],
    },
  });
  writeJSON(join(userDir, "settings.json"), {
    enabledPlugins: { "global-lsp@fixture": true },
  });
  writeJSON(join(projectDir, ".claude", "settings.local.json"), {
    enabledPlugins: { "project-lsp@fixture": true },
  });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("GET /api/lsp", () => {
  test("keeps Global and Project plugin installations in separate scope views", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });

    const globalResponse = await app.request("/api/lsp");
    expect(globalResponse.status).toBe(200);
    const global = await globalResponse.json() as {
      servers: Array<{ name: string; installScope: string }>;
    };
    expect(global.servers).toEqual([
      expect.objectContaining({ name: "global", installScope: "user" }),
    ]);

    const projectResponse = await app.request(
      `/api/lsp?view=project&projectDir=${encodeURIComponent(projectDir)}`,
    );
    expect(projectResponse.status).toBe(200);
    const projectText = await projectResponse.text();
    expect(projectText).not.toContain("must-not-leak");
    const project = JSON.parse(projectText) as {
      servers: Array<{ name: string; installScope: string; configuration: { envKeys: string[] } }>;
    };
    expect(project.servers).toEqual([
      expect.objectContaining({
        name: "project",
        installScope: "local",
        configuration: expect.objectContaining({ envKeys: ["PRIVATE_TOKEN"] }),
      }),
    ]);
  });

  test("requires a selected project for the Project view", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const response = await app.request("/api/lsp?view=project");
    expect(response.status).toBe(400);
  });
});

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { applyHookMutation, listHooks, planHookMutation } from "./hooks";
import { applyMemoryMutation, listMemory, planMemoryMutation, readMemoryContent } from "./memory";
import { applyModelMutation, listModelSettings, planModelMutation } from "./model";
import { applyPermissionMutation, listPermissions, planPermissionMutation } from "./permissions";
import { buildSettingsSources } from "./settings-sources";
import { createApp } from "../index";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-behavior-"));
  roots.push(root);
  const userDir = join(root, "config");
  const projectDir = join(root, "project");
  mkdirSync(join(userDir, "projects"), { recursive: true });
  mkdirSync(join(projectDir, ".claude", "rules"), { recursive: true });
  return { root, userDir, projectDir };
}

function json(path: string, value: unknown) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

describe("Hooks behavior surface", () => {
  test("keeps secret header values out of inventory and applies the reviewed domain action", () => {
    const { userDir, projectDir } = fixture();
    json(join(projectDir, ".claude", "settings.json"), {
      hooks: {
        PreToolUse: [{
          matcher: "Bash",
          hooks: [{ type: "http", url: "https://example.test/hook", headers: { Authorization: "secret" } }],
        }],
      },
    });
    const sources = buildSettingsSources({ userDir, projectDir });
    const inventory = listHooks({ userDir, projectDir, view: "project", settingsSources: sources, installedPlugins: [] });
    expect(inventory.hooks).toHaveLength(1);
    expect(inventory.hooks[0]?.handler.headerNames).toEqual(["Authorization"]);
    expect(JSON.stringify(inventory)).not.toContain("secret");

    const operation = {
      action: "create",
      scope: "project",
      event: "Stop",
      handler: { type: "command", command: "./scripts/cleanup.sh" },
    } as const;
    const plan = planHookMutation(userDir, projectDir, operation);
    expect(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8")).not.toContain("cleanup");
    expect(applyHookMutation(userDir, projectDir, operation, plan.fingerprint).status).toBe("applied");
    expect(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8")).toContain("./scripts/cleanup.sh");
  });
});

describe("Permissions behavior surface", () => {
  test("shows inactive auto-mode rules and preserves deny/ask/allow precedence data", () => {
    const { root, userDir, projectDir } = fixture();
    json(join(root, ".claude.json"), {
      projects: { [projectDir]: { hasTrustDialogAccepted: true } },
    });
    json(join(userDir, "settings.json"), {
      permissions: { defaultMode: "auto", allow: ["Bash"], deny: ["Bash(rm:*)"] },
    });
    json(join(projectDir, ".claude", "settings.json"), {
      permissions: { ask: ["WebFetch"], allow: ["Edit(src/**)"] },
    });
    const sources = buildSettingsSources({ userDir, projectDir });
    const inventory = listPermissions({ userDir, projectDir, settingsSources: sources });
    expect(inventory.mode).toBe("auto");
    expect(inventory.rules.find((rule) => rule.rule === "Bash")?.active).toBe(false);
    expect(new Set(inventory.rules.map((rule) => rule.bucket))).toEqual(new Set(["deny", "ask", "allow"]));

    const operation = {
      action: "create", scope: "project", bucket: "deny", rule: "Read(.env)",
    } as const;
    const plan = planPermissionMutation(userDir, projectDir, operation);
    expect(applyPermissionMutation(userDir, projectDir, operation, plan.fingerprint).status).toBe("applied");
    expect(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8")).toContain("Read(.env)");
  });
});

describe("Memory behavior surface", () => {
  test("separates editable instructions from display-only auto memory and reviews edits", () => {
    const { root, userDir, projectDir } = fixture();
    writeFileSync(join(projectDir, "CLAUDE.md"), "# Project instructions\n");
    writeFileSync(join(projectDir, ".claude", "rules", "testing.md"), "---\npaths:\n  - src/**\n---\n# Tests\n");
    const autoDir = join(userDir, "projects", projectDir.replaceAll("/", "-"), "memory");
    mkdirSync(autoDir, { recursive: true });
    writeFileSync(join(autoDir, "MEMORY.md"), "# Runtime memory\n");
    const sources = buildSettingsSources({ userDir, projectDir });
    const inventory = listMemory({ userDir, projectDir, view: "project", settingsSources: sources });
    expect(inventory.files.map((file) => file.kind)).toEqual(["claude", "rule", "auto-index"]);
    expect(inventory.files.find((file) => file.kind === "auto-index")?.editable).toBe(false);
    const projectMemory = inventory.files.find((file) => file.kind === "claude")!;
    expect(readMemoryContent(
      { userDir, projectDir, view: "project", settingsSources: sources },
      projectMemory.id,
      root,
    ).content)
      .toContain("Project instructions");

    const operation = { action: "update", id: projectMemory.id, content: "# Updated instructions\n" } as const;
    const plan = planMemoryMutation(userDir, projectDir, "project", sources, operation);
    expect(applyMemoryMutation(userDir, projectDir, "project", sources, operation, plan.fingerprint).status).toBe("applied");
    expect(readFileSync(join(projectDir, "CLAUDE.md"), "utf8")).toBe("# Updated instructions\n");
  });
});

describe("Model behavior surface", () => {
  test("reports precedence and timing while writing only the selected scope", () => {
    const { userDir, projectDir } = fixture();
    json(join(userDir, "settings.json"), { model: "sonnet", effortLevel: "medium" });
    json(join(projectDir, ".claude", "settings.json"), { model: "opus" });
    const sources = buildSettingsSources({ userDir, projectDir });
    const inventory = listModelSettings({ userDir, projectDir, settingsSources: sources });
    const model = inventory.settings.find((setting) => setting.key === "model")!;
    expect(model.value).toBe("opus");
    expect(model.timing).toBe("model-command");
    expect(inventory.effectiveModelKnown).toBe(false);

    const operation = { action: "set", scope: "local", key: "effortLevel", value: "high" } as const;
    const plan = planModelMutation(userDir, projectDir, sources, operation);
    expect(applyModelMutation(userDir, projectDir, sources, operation, plan.fingerprint).status).toBe("applied");
    expect(readFileSync(join(projectDir, ".claude", "settings.local.json"), "utf8")).toContain('"high"');
    expect(readFileSync(join(userDir, "settings.json"), "utf8")).toContain('"medium"');
  });
});

describe("Behavior HTTP review contract", () => {
  test("returns domain operations from preview and accepts them unchanged at apply", async () => {
    const { userDir, projectDir } = fixture();
    json(join(projectDir, ".claude", "settings.json"), {
      hooks: {
        PreToolUse: [{
          hooks: [{
            type: "http",
            url: "https://example.test/hook",
            headers: { Authorization: "Bearer route-secret" },
            vendorPayload: { privateValue: "must-not-leave-server" },
          }],
        }],
      },
    });
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const cases = [
      {
        path: "hooks",
        operation: {
          action: "create", scope: "project", event: "Stop",
          handler: { type: "command", command: "./scripts/cleanup.sh" },
        },
      },
      {
        path: "permissions",
        operation: {
          action: "create", scope: "project", bucket: "deny", rule: "Read(.env)",
        },
      },
      {
        path: "model",
        operation: {
          action: "set", scope: "project", key: "model", value: "sonnet",
        },
      },
    ] as const;

    for (const entry of cases) {
      const query = `?projectDir=${encodeURIComponent(projectDir)}`;
      const previewResponse = await app.request(`/api/${entry.path}/operations/preview${query}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(entry.operation),
      });
      expect(previewResponse.status).toBe(200);
      const preview = await previewResponse.json() as { operation: unknown; fingerprint: string };
      expect(preview.operation).toEqual(entry.operation);
      expect(JSON.stringify(preview)).not.toContain("route-secret");
      expect(JSON.stringify(preview)).not.toContain("must-not-leave-server");

      const applyResponse = await app.request(`/api/${entry.path}/operations/apply${query}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(preview),
      });
      expect(applyResponse.status).toBe(200);
    }
  });
});

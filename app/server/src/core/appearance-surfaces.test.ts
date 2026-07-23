import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../index";
import { buildSettingsSources } from "./settings-sources";
import {
  applyOutputStyleMutation,
  listOutputStyles,
  planOutputStyleMutation,
} from "./output-styles";
import {
  applyStatuslineMutation,
  listStatuslines,
  planStatuslineMutation,
} from "./statusline";
import {
  applyThemeKeysMutation,
  listThemeKeys,
  planThemeKeysMutation,
} from "./theme-keys";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-appearance-"));
  roots.push(root);
  const userDir = join(root, ".claude");
  const projectDir = join(root, "project");
  mkdirSync(userDir, { recursive: true });
  mkdirSync(join(projectDir, ".claude"), { recursive: true });
  return { root, userDir, projectDir };
}
function json(path: string, value: unknown) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}
function style(name: string, keep = false) {
  return `---\nname: ${name}\ndescription: ${name} responses\nkeep-coding-instructions: ${keep}\n---\n\n# ${name}\n`;
}

describe("Output styles appearance surface", () => {
  test("keeps Global and Project files separate and selects by exact frontmatter name", () => {
    const { userDir, projectDir } = fixture();
    mkdirSync(join(userDir, "output-styles"), { recursive: true });
    mkdirSync(join(projectDir, ".claude", "output-styles"), { recursive: true });
    writeFileSync(join(userDir, "output-styles", "global.md"), style("Global voice"));
    writeFileSync(join(projectDir, ".claude", "output-styles", "review.md"), style("Review Partner", true));
    json(join(projectDir, ".claude", "settings.json"), { outputStyle: "Review Partner" });
    const sources = buildSettingsSources({ userDir, projectDir });

    const global = listOutputStyles({ userDir, projectDir, view: "user", settingsSources: sources });
    const project = listOutputStyles({ userDir, projectDir, view: "project", settingsSources: sources });
    expect(global.styles.some((item) => item.name === "Global voice")).toBe(true);
    expect(global.styles.some((item) => item.name === "Review Partner")).toBe(false);
    expect(project.styles.map((item) => item.name)).toEqual(["Review Partner"]);
    expect(project.styles[0]?.selected).toBe(true);
    expect(project.styles[0]?.keepCodingInstructions).toBe(true);
  });

  test("creates, edits, and deletes a reviewed Project style without touching Global files", () => {
    const { userDir, projectDir } = fixture();
    const sources = buildSettingsSources({ userDir, projectDir });
    const input = { userDir, projectDir, view: "project", settingsSources: sources };
    const create = {
      action: "create", scope: "project", fileName: "review.md", content: style("Review"),
    } as const;
    const createPlan = planOutputStyleMutation(input, create);
    expect(applyOutputStyleMutation(input, create, createPlan.fingerprint).status).toBe("applied");
    const item = listOutputStyles(input).styles[0]!;
    const update = { action: "update", id: item.id, content: style("Review", true) } as const;
    const updatePlan = planOutputStyleMutation(input, update);
    expect(applyOutputStyleMutation(input, update, updatePlan.fingerprint).status).toBe("applied");
    expect(readFileSync(item.path!, "utf8")).toContain("keep-coding-instructions: true");
    const remove = { action: "delete", id: item.id } as const;
    const removePlan = planOutputStyleMutation(input, remove);
    expect(applyOutputStyleMutation(input, remove, removePlan.fingerprint).status).toBe("applied");
    expect(existsSync(item.path!)).toBe(false);
    expect(existsSync(join(userDir, "output-styles", "review.md"))).toBe(false);
  });
});

describe("Statusline appearance surface", () => {
  test("reports scalar precedence and applies reviewed Project configuration", () => {
    const { userDir, projectDir } = fixture();
    json(join(userDir, "settings.json"), {
      statusLine: { type: "command", command: "printf global" },
    });
    json(join(projectDir, ".claude", "settings.json"), {
      statusLine: { type: "command", command: "printf project", refreshInterval: 5 },
    });
    const sources = buildSettingsSources({ userDir, projectDir });
    const inventory = listStatuslines({ userDir, projectDir, settingsSources: sources });
    expect(inventory.items[0]?.command).toBe("printf project");
    expect(inventory.items[0]?.winningSource).toBe("projectSettings");
    expect(inventory.items[0]?.refreshInterval).toBe(5);

    const operation = {
      action: "set",
      scope: "local",
      key: "subagentStatusLine",
      value: { type: "command", command: "node .claude/subagent-line.js" },
    } as const;
    const plan = planStatuslineMutation(userDir, projectDir, operation);
    expect(applyStatuslineMutation(userDir, projectDir, operation, plan.fingerprint).status).toBe("applied");
    expect(readFileSync(join(projectDir, ".claude", "settings.local.json"), "utf8"))
      .toContain("subagent-line.js");
    expect(readFileSync(join(userDir, "settings.json"), "utf8")).toContain("printf global");
  });
});

describe("Theme and keybindings appearance surface", () => {
  test("reads user-owned files, validates silent keybinding failures, and reviews writes", () => {
    const { userDir } = fixture();
    mkdirSync(join(userDir, "themes"), { recursive: true });
    json(join(userDir, "themes", "slate.json"), {
      name: "Slate",
      base: "dark",
      overrides: { primary: "#abc" },
    });
    json(join(userDir, "settings.json"), { theme: "custom:slate" });
    json(join(userDir, "keybindings.json"), {
      bindings: [{
        context: "Chat",
        bindings: {
          "ctrl+c": "chat:submit",
          "ctrl+b": "chat:stash",
          "ctrl+]": "app:openArtifact",
          "ctrl+y": "bogus:action",
        },
      }],
    });
    const sources = buildSettingsSources({ userDir });
    const inventory = listThemeKeys({ userDir, settingsSources: sources });
    expect(inventory.themes[0]?.selected).toBe(true);
    expect(inventory.themes[0]?.overrideCount).toBe(1);
    expect(inventory.keybindings.issues.some((issue) => issue.message.includes("reserved"))).toBe(true);
    expect(inventory.keybindings.issues.some((issue) => issue.message.includes("tmux"))).toBe(true);
    expect(inventory.keybindings.issues.some((issue) => issue.message.includes("Unknown action"))).toBe(true);
    expect(inventory.keybindings.issues.some((issue) => issue.keystroke === "ctrl+]" && issue.message.includes("syntax"))).toBe(false);

    const operation = {
      action: "update-theme",
      id: inventory.themes[0]!.id,
      content: '{\n  "name": "Slate refined",\n  "base": "dark",\n  "overrides": {}\n}\n',
    } as const;
    const plan = planThemeKeysMutation({ userDir, settingsSources: sources }, operation);
    expect(applyThemeKeysMutation({ userDir, settingsSources: sources }, operation, plan.fingerprint).status)
      .toBe("applied");
    expect(readFileSync(inventory.themes[0]!.path, "utf8")).toContain("Slate refined");
  });
});

describe("Appearance HTTP contract", () => {
  test("serves all inventories and keeps preview/apply domain operations stable", async () => {
    const { userDir, projectDir } = fixture();
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    for (const path of ["output-styles", "statusline", "theme-keys"]) {
      const query = path === "theme-keys" ? "" : `?view=project&projectDir=${encodeURIComponent(projectDir)}`;
      const response = await app.request(`/api/${path}${query}`);
      expect(response.status).toBe(200);
    }
    const operation = {
      action: "create",
      scope: "project",
      fileName: "focused.md",
      content: style("Focused"),
    } as const;
    const query = `?view=project&projectDir=${encodeURIComponent(projectDir)}`;
    const previewResponse = await app.request(`/api/output-styles/operations/preview${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(operation),
    });
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as { operation: unknown; fingerprint: string };
    expect(preview.operation).toEqual(operation);
    const applyResponse = await app.request(`/api/output-styles/operations/apply${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(preview),
    });
    expect(applyResponse.status).toBe(200);
  });
});

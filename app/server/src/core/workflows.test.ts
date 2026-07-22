import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { listWorkflows, parseWorkflowMeta } from "./workflows";

const SCRIPT = (name: string, description = "Coordinate a review.") => `export const meta = {
  name: ${JSON.stringify(name)},
  description: ${JSON.stringify(description)},
  phases: [{ title: 'Review', model: 'sonnet' }],
}
const results = await parallel([() => agent('review')])
return results
`;

describe("workflow read model", () => {
  const roots: string[] = [];
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

  test("parses the first literal meta block without executing the script", () => {
    const meta = parseWorkflowMeta(`${SCRIPT("safe-name")}\nthrow new Error('must never execute')`);
    expect(meta.name).toBe("safe-name");
    expect(meta.phases).toEqual([{ title: "Review", model: "sonnet" }]);
  });

  test("enforces first-statement and literal-only metadata", () => {
    expect(() => parseWorkflowMeta(`const before = true;\n${SCRIPT("late")}`)).toThrow("FIRST statement");
    expect(() => parseWorkflowMeta("export const meta = { name: getName(), description: 'x' }"))
      .toThrow("non-literal node type");
    expect(() => parseWorkflowMeta("export const meta = { name: `x${value}`, description: 'x' }"))
      .toThrow("template interpolation");
  });

  test("uses meta.name as identity, detects collisions, and marks nested files as not loaded", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-workflows-")); roots.push(root);
    const dir = join(root, "workflows"); mkdirSync(join(dir, "nested"), { recursive: true });
    writeFileSync(join(dir, "one.js"), SCRIPT("shared"));
    writeFileSync(join(dir, "two.js"), SCRIPT("shared", "Second definition."));
    writeFileSync(join(dir, "nested", "ignored.js"), SCRIPT("ignored"));
    writeFileSync(join(dir, "nested", "broken.js"), "export const meta = { name: 'broken' }");
    const items = listWorkflows({ userDir: root });
    expect(items).toHaveLength(4);
    const loaded = items.filter((item) => item.status === "loaded");
    expect(loaded.every((item) => item.invocationName === "shared")).toBe(true);
    expect(loaded.every((item) => item.duplicatePaths.length === 1)).toBe(true);
    expect(loaded.every((item) => item.severity === "warning")).toBe(true);
    expect(loaded.every((item) => item.nameDiffersFromFile)).toBe(true);
    const nested = items.find((item) => item.fileName === "ignored.js");
    expect(nested?.status).toBe("nested");
    expect(nested?.severity).toBe("warning");
    expect(nested?.diagnostic).toContain("does not recurse");
    const brokenNested = items.find((item) => item.fileName === "broken.js");
    expect(brokenNested?.status).toBe("nested");
    expect(brokenNested?.severity).toBe("error");
    expect(brokenNested?.diagnostic).toContain("meta.description");
  });

  test("surfaces near-miss extensions and invalid metadata instead of silently dropping them", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-workflow-diagnostics-")); roots.push(root);
    const dir = join(root, "workflows"); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "wrong.mjs"), SCRIPT("wrong"));
    writeFileSync(join(dir, "broken.js"), "export const meta = { name: 'broken' }");
    const items = listWorkflows({ userDir: root });
    expect(items.find((item) => item.fileName === "wrong.mjs")?.status).toBe("near-miss");
    expect(items.find((item) => item.fileName === "wrong.mjs")?.severity).toBe("warning");
    expect(items.find((item) => item.fileName === "broken.js")?.diagnostic).toContain("meta.description");
    expect(items.find((item) => item.fileName === "broken.js")?.severity).toBe("error");
  });

  test("uses current plugin workflow paths instead of the default directory", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-plugin-workflows-")); roots.push(root);
    const plugin = join(root, "plugin");
    mkdirSync(join(plugin, "workflows"), { recursive: true });
    mkdirSync(join(plugin, "extra"), { recursive: true });
    mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
    writeFileSync(join(plugin, "workflows", "default.js"), SCRIPT("default"));
    writeFileSync(join(plugin, "extra", "extra.js"), SCRIPT("extra"));
    writeFileSync(join(plugin, ".claude-plugin", "plugin.json"), JSON.stringify({ workflows: ["extra"] }));
    const items = listWorkflows({
      userDir: root,
      installedPlugins: [{ pluginId: "demo@official", installPath: plugin }],
    });
    expect(items.map((item) => item.invocationName)).toEqual(["demo:extra"]);
    expect(items.every((item) => item.isPluginWorkflow)).toBe(true);
  });
});

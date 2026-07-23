import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { customLspSourceRoot, planCustomLsp } from "./custom-lsp";

function definition() {
  return {
    name: "typescript",
    command: "typescript-language-server",
    args: ["--stdio"],
    extensionToLanguage: { ".ts": "typescript", ".tsx": "typescriptreact" },
    diagnostics: true,
  };
}

describe("planCustomLsp", () => {
  test("creates a reviewed three-file local marketplace without touching disk", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-custom-lsp-"));
    try {
      const plan = planCustomLsp(root, {
        scope: "user",
        definition: definition(),
      }, () => "1234abcd");
      expect(plan.pluginId).toBe("ccstack-lsp-typescript@ccstack-lsp-typescript-1234abcd");
      expect(plan.diff.files).toHaveLength(3);
      expect(plan.diff.files.every((file) => file.before === undefined)).toBe(true);
      expect(plan.diff.files[2]!.after).toContain('"diagnostics": true');
      expect(plan.commands[1]).toEqual([
        "claude", "plugin", "marketplace", "add", plan.sourceRoot, "--scope", "user",
      ]);
      expect(Bun.file(plan.diff.files[0]!.path).exists()).resolves.toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("keeps project-shared source in .ccstack and local-private source outside the repo", () => {
    const userDir = "/fixture/user/.claude";
    const projectDir = "/fixture/project";
    expect(customLspSourceRoot({
      userDir, projectDir, scope: "project", pluginName: "ccstack-lsp-rust",
    })).toBe("/fixture/project/.ccstack/lsp/ccstack-lsp-rust");
    const local = customLspSourceRoot({
      userDir, projectDir, scope: "local", pluginName: "ccstack-lsp-rust",
    });
    expect(local.startsWith("/fixture/user/.claude/ccstack/projects/")).toBe(true);
    expect(local.includes("/fixture/project")).toBe(false);
  });

  test("rejects the command-with-arguments trap and case-colliding extensions", () => {
    expect(() => planCustomLsp("/tmp/ccstack", {
      scope: "user",
      definition: { ...definition(), command: "typescript-language-server --stdio" },
    })).toThrow("must not contain spaces");
    expect(() => planCustomLsp("/tmp/ccstack", {
      scope: "user",
      definition: {
        ...definition(),
        extensionToLanguage: { ".C": "cpp", ".c": "c" },
      },
    })).toThrow("duplicates another extension");
  });

  test("refuses to overwrite a different authored plugin with the same name", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-custom-lsp-collision-"));
    try {
      const existing = join(root, "ccstack", "lsp", "ccstack-lsp-typescript", ".claude-plugin");
      mkdirSync(existing, { recursive: true });
      writeFileSync(join(existing, "marketplace.json"), "{}\n");
      expect(() => planCustomLsp(root, {
        scope: "user",
        definition: definition(),
      }, () => "1234abcd")).toThrow("already exists");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

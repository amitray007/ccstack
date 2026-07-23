import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildSettingsSources } from "./settings-sources";
import {
  applyWorktreeMutation,
  listWorktrees,
  parseGitWorktreeList,
  parseWorktreeMutationOperation,
  planWorktreeMutation,
} from "./worktrees";

const roots: string[] = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-worktrees-"));
  roots.push(root);
  const userDir = join(root, "user");
  const projectDir = join(root, "project");
  mkdirSync(join(projectDir, ".claude"), { recursive: true });
  mkdirSync(userDir, { recursive: true });
  writeFileSync(join(userDir, "settings.json"), JSON.stringify({
    worktree: { baseRef: "fresh", symlinkDirectories: ["node_modules"] },
  }));
  writeFileSync(join(projectDir, ".claude", "settings.json"), JSON.stringify({
    worktree: { bgIsolation: "worktree", sparsePaths: ["app"] },
  }));
  writeFileSync(join(projectDir, ".worktreeinclude"), "# Local files\n.env\n");
  return { userDir, projectDir };
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("worktree inventory", () => {
  test("separates project settings while resolving inherited scalar defaults", () => {
    const { userDir, projectDir } = fixture();
    const inventory = listWorktrees({
      userDir,
      projectDir,
      view: "project",
      settingsSources: buildSettingsSources({ userDir, projectDir }),
      gitWorktreeOutput: `worktree ${projectDir}\nHEAD abc\nbranch refs/heads/main\n`,
    });
    expect(inventory.settings).toHaveLength(1);
    expect(inventory.effective.baseRef).toBe("fresh");
    expect(inventory.effective.bgIsolation).toBe("worktree");
    expect(inventory.include?.path).toBe(join(projectDir, ".worktreeinclude"));
    expect(inventory.runtime).toHaveLength(1);
  });

  test("parses porcelain runtime state without reading worktree contents", () => {
    expect(parseGitWorktreeList(
      "worktree /repo\nHEAD abc\nbranch refs/heads/main\n\nworktree /repo/.claude/worktrees/x\nHEAD def\ndetached\n",
      "/repo/.claude/worktrees",
    )).toEqual([
      expect.objectContaining({ path: "/repo", branch: "main", standardClaudeDirectory: false }),
      expect.objectContaining({ path: "/repo/.claude/worktrees/x", detached: true, standardClaudeDirectory: true }),
    ]);
  });
});

describe("worktree mutations", () => {
  test("reviews and applies .worktreeinclude at the repository root", () => {
    const { userDir, projectDir } = fixture();
    const operation = parseWorktreeMutationOperation({
      action: "set-include",
      content: ".env\n.env.local",
    });
    const plan = planWorktreeMutation(userDir, projectDir, operation);
    expect(plan.filePath).toBe(join(projectDir, ".worktreeinclude"));
    expect(applyWorktreeMutation(userDir, projectDir, operation, plan.fingerprint).status).toBe("applied");
    expect(readFileSync(join(projectDir, ".worktreeinclude"), "utf8")).toBe(".env\n.env.local\n");
  });

  test("edits one nested settings key without replacing sibling keys", () => {
    const { userDir, projectDir } = fixture();
    const operation = parseWorktreeMutationOperation({
      action: "set-setting",
      scope: "project",
      key: "baseRef",
      value: "head",
    });
    const plan = planWorktreeMutation(userDir, projectDir, operation);
    expect(applyWorktreeMutation(userDir, projectDir, operation, plan.fingerprint).status).toBe("applied");
    expect(JSON.parse(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8")))
      .toEqual({ worktree: { bgIsolation: "worktree", sparsePaths: ["app"], baseRef: "head" } });
  });

  test("rejects negated include patterns and unsafe array paths", () => {
    expect(() => parseWorktreeMutationOperation({
      action: "set-include",
      content: "!.env",
    })).toThrow("Negated");
    expect(() => parseWorktreeMutationOperation({
      action: "set-setting",
      scope: "user",
      key: "sparsePaths",
      value: ["../secret"],
    })).toThrow("relative");
  });
});

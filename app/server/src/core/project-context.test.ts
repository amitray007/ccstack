import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ProjectContextError, resolveProjectContext } from "./project-context";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-project-"));
  roots.push(root);
  return root;
}

describe("resolveProjectContext", () => {
  test("normalizes a nested folder to its nearest Git repository root", () => {
    const root = tempRoot();
    mkdirSync(join(root, ".git"));
    const nested = join(root, "packages", "web");
    mkdirSync(nested, { recursive: true });

    expect(resolveProjectContext(nested)).toEqual({
      dir: realpathSync(root),
      label: root.split("/").at(-1)!,
      isGitRepository: true,
    });
  });

  test("keeps a non-Git folder as the project root", () => {
    const root = tempRoot();
    expect(resolveProjectContext(root)).toEqual({
      dir: realpathSync(root),
      label: root.split("/").at(-1)!,
      isGitRepository: false,
    });
  });

  test("rejects relative, missing, and file paths", () => {
    expect(() => resolveProjectContext("relative/path")).toThrow(ProjectContextError);
    expect(() => resolveProjectContext(join(tempRoot(), "missing"))).toThrow(ProjectContextError);
    const root = tempRoot();
    const file = join(root, "file.txt");
    writeFileSync(file, "x");
    expect(() => resolveProjectContext(file)).toThrow("must point to a folder");
  });
});

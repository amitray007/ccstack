import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  computeCreateWorkflowDiff,
  computeDeleteWorkflowDiff,
  computeEditWorkflowDiff,
  isPathInsideWorkflowsDir,
  validateWorkflowContent,
  validateWorkflowName,
} from "./workflow-crud";

describe("workflow CRUD", () => {
  const roots: string[] = [];
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

  test("validates flat workflow names and rejects path-shaped names", () => {
    expect(validateWorkflowName("release-review").ok).toBe(true);
    expect(validateWorkflowName("release_review.v2").ok).toBe(true);
    expect(validateWorkflowName("../escape").ok).toBe(false);
    expect(validateWorkflowName("team/review").ok).toBe(false);
    expect(validateWorkflowName(" review ").ok).toBe(false);
  });

  test("creates a parseable scaffold without touching disk", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-workflow-crud-")); roots.push(root);
    const workflowsDir = join(root, "workflows");
    const diff = computeCreateWorkflowDiff({
      workflowsDir,
      name: "release-review",
      description: "Coordinate a release review.",
    });
    expect(diff.files[0]?.path).toBe(join(workflowsDir, "release-review.js"));
    expect(diff.files[0]?.before).toBeUndefined();
    expect(diff.files[0]?.after).toContain("name: \"release-review\"");
    expect(validateWorkflowContent(diff.files[0]!.after!).description).toBe("Coordinate a release review.");
  });

  test("rejects oversized or invalid workflow source before producing an edit", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-workflow-edit-")); roots.push(root);
    const workflowsDir = join(root, "workflows");
    mkdirSync(workflowsDir);
    const path = join(workflowsDir, "review.js");
    writeFileSync(path, "export const meta = { name: 'review', description: 'Review.' }\nreturn {}\n");
    expect(() => computeEditWorkflowDiff({
      workflowsDir,
      workflowPath: path,
      content: "export const meta = { name: getName(), description: 'Review.' }",
      invocationName: "review",
    })).toThrow("non-literal");
    expect(() => validateWorkflowContent(`export const meta = { name: 'large', description: '${"x".repeat(524_288)}' }`))
      .toThrow("512 KiB");
  });

  test("keeps edit and delete targets inside the selected workflows directory", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-workflow-path-")); roots.push(root);
    const workflowsDir = join(root, "workflows");
    const outside = join(root, "outside.js");
    expect(isPathInsideWorkflowsDir(join(workflowsDir, "inside.js"), workflowsDir)).toBe(true);
    expect(isPathInsideWorkflowsDir(outside, workflowsDir)).toBe(false);
    expect(() => computeDeleteWorkflowDiff({
      workflowsDir,
      workflowPath: outside,
      invocationName: "outside",
    })).toThrow("outside");
  });
});

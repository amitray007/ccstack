import { existsSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { applyDiff, computeFileDiff, type ApplyResult } from "./dry-run";
import type { Diff } from "./diff";
import { MAX_WORKFLOW_BYTES, parseWorkflowMeta, type WorkflowMetaView } from "./workflows";

export type WorkflowMutationScope = "user" | "project";

export function validateWorkflowName(name: string): { ok: true } | { ok: false; reason: string } {
  if (name.length === 0) return { ok: false, reason: "Name cannot be empty." };
  if (name.trim() !== name) return { ok: false, reason: "Name cannot have leading or trailing whitespace." };
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
    return {
      ok: false,
      reason: "Use letters, numbers, hyphens, underscores, or dots. Workflow names cannot contain paths or namespaces.",
    };
  }
  return { ok: true };
}

export function workflowPath(workflowsDir: string, name: string): string {
  return join(workflowsDir, `${name}.js`);
}

export function workflowFileExists(workflowsDir: string, name: string): boolean {
  return existsSync(workflowPath(workflowsDir, name));
}

export function isPathInsideWorkflowsDir(candidate: string, workflowsDir: string): boolean {
  const rel = relative(resolve(workflowsDir), resolve(candidate));
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

export function validateWorkflowContent(content: string): WorkflowMetaView {
  const sizeBytes = Buffer.byteLength(content, "utf8");
  if (sizeBytes > MAX_WORKFLOW_BYTES) {
    throw new Error(`Workflow source exceeds the 512 KiB limit (${sizeBytes} bytes).`);
  }
  return parseWorkflowMeta(content);
}

function scaffoldWorkflow(name: string, description: string): string {
  return `export const meta = {
  name: ${JSON.stringify(name)},
  description: ${JSON.stringify(description)},
  phases: [],
}

// Coordinate agents with agent(), parallel(), pipeline(), or workflow().
// Workflow scripts run in Claude's sandboxed workflow runtime, not Node.js.
return {}
`;
}

export function computeCreateWorkflowDiff(input: {
  workflowsDir: string;
  name: string;
  description: string;
}): Diff {
  const content = scaffoldWorkflow(input.name, input.description);
  validateWorkflowContent(content);
  return computeFileDiff({
    path: workflowPath(input.workflowsDir, input.name),
    after: content,
    summary: `Create workflow '/${input.name}'`,
  });
}

export function computeEditWorkflowDiff(input: {
  workflowsDir: string;
  workflowPath: string;
  content: string;
  invocationName: string;
}): Diff {
  if (!isPathInsideWorkflowsDir(input.workflowPath, input.workflowsDir)) {
    throw new Error("Workflow path is outside the selected workflows directory.");
  }
  validateWorkflowContent(input.content);
  return computeFileDiff({
    path: input.workflowPath,
    after: input.content,
    summary: `Edit workflow '/${input.invocationName}'`,
  });
}

export function computeDeleteWorkflowDiff(input: {
  workflowsDir: string;
  workflowPath: string;
  invocationName: string;
}): Diff {
  if (!isPathInsideWorkflowsDir(input.workflowPath, input.workflowsDir)) {
    throw new Error("Workflow path is outside the selected workflows directory.");
  }
  return computeFileDiff({
    path: input.workflowPath,
    after: undefined,
    summary: `Delete workflow '/${input.invocationName}'`,
  });
}

export function applyWorkflowDiff(diff: Diff): ApplyResult {
  return applyDiff(diff);
}

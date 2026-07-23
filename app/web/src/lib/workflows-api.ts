import type { ApplyResult, Diff } from "./skills-api";

export type WorkflowSource =
  | { kind: "personal" }
  | { kind: "project"; label: string }
  | { kind: "plugin"; pluginId: string; pluginName: string; marketplace: string };

export interface WorkflowPhase {
  title: string;
  detail?: string;
  model?: string;
}

export interface WorkflowMetaView {
  name?: string;
  description?: string;
  title?: string;
  whenToUse?: string;
  phases: WorkflowPhase[];
  fields: Record<string, unknown>;
  unknownKeys: string[];
}

export interface WorkflowListItem {
  surface: {
    tier: "EditableConfig";
    kind: "workflow";
    path: string;
    realPath: string;
    isSymlink: boolean;
    scope: "user" | "project" | "plugin";
    identity: string;
  };
  invocationName: string;
  source: WorkflowSource;
  meta: WorkflowMetaView;
  status: "loaded" | "invalid" | "oversize" | "near-miss" | "nested";
  severity: "ok" | "warning" | "error";
  diagnostic?: string;
  sizeBytes: number;
  fileName: string;
  nameDiffersFromFile: boolean;
  duplicatePaths: string[];
  isPluginWorkflow: boolean;
  effectTiming: "next-session";
}

function withQuery(path: string, params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  return query.size > 0 ? `${path}?${query}` : path;
}

async function readError(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return body.error ?? fallback;
}

export async function fetchWorkflows(opts: { projectDir?: string; view?: "project" } = {}) {
  const response = await fetch(withQuery("/api/workflows", opts));
  if (!response.ok) throw new Error(await readError(response, `Could not load workflows (${response.status}).`));
  return (await response.json() as { workflows: WorkflowListItem[] }).workflows;
}

export async function fetchWorkflowContent(path: string, projectDir?: string) {
  const response = await fetch(withQuery(`/api/workflows/${encodeURIComponent(path)}/content`, { projectDir }));
  if (!response.ok) throw new Error(await readError(response, `Could not load workflow (${response.status}).`));
  return (await response.json() as { content: string }).content;
}

export type WorkflowCreateScope = "user" | "project";

export interface WorkflowCreateOperation {
  action: "create";
  scope: WorkflowCreateScope;
  name: string;
  description: string;
}

export interface WorkflowCreatePreview {
  operation: WorkflowCreateOperation;
  filePath: string;
  diff: Diff;
  fingerprint: string;
}

export async function previewCreateWorkflow(
  input: { name: string; description: string },
  opts: { scope: WorkflowCreateScope; projectDir?: string },
): Promise<WorkflowCreatePreview> {
  const response = await fetch(withQuery("/api/workflows/create/diff", opts), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(await readError(response, `Could not prepare workflow creation (${response.status}).`));
  return await response.json() as WorkflowCreatePreview;
}

export async function applyCreateWorkflow(
  preview: WorkflowCreatePreview,
  projectDir?: string,
): Promise<ApplyResult> {
  const response = await fetch(withQuery("/api/workflows/create/apply", { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: preview.operation, diff: preview.diff }),
  });
  if (!response.ok) throw new Error(await readError(response, `Could not create workflow (${response.status}).`));
  return (await response.json() as { result: ApplyResult }).result;
}

export async function dryRunWorkflowContent(path: string, content: string, projectDir?: string): Promise<Diff> {
  const response = await fetch(withQuery(`/api/workflows/${encodeURIComponent(path)}/content/diff`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content }),
  });
  if (!response.ok) throw new Error(await readError(response, `Could not check workflow changes (${response.status}).`));
  return (await response.json() as { diff: Diff }).diff;
}

export async function applyWorkflowContent(path: string, diff: Diff, projectDir?: string): Promise<ApplyResult> {
  const response = await fetch(withQuery(`/api/workflows/${encodeURIComponent(path)}/content/apply`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diff }),
  });
  if (!response.ok) throw new Error(await readError(response, `Could not save workflow (${response.status}).`));
  return (await response.json() as { result: ApplyResult }).result;
}

export async function dryRunDeleteWorkflow(path: string, projectDir?: string): Promise<Diff> {
  const response = await fetch(withQuery(`/api/workflows/${encodeURIComponent(path)}/delete/diff`, { projectDir }), {
    method: "POST",
  });
  if (!response.ok) throw new Error(await readError(response, `Could not check workflow deletion (${response.status}).`));
  return (await response.json() as { diff: Diff }).diff;
}

export async function applyDeleteWorkflow(path: string, diff: Diff, projectDir?: string): Promise<ApplyResult> {
  const response = await fetch(withQuery(`/api/workflows/${encodeURIComponent(path)}/delete/apply`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diff }),
  });
  if (!response.ok) throw new Error(await readError(response, `Could not delete workflow (${response.status}).`));
  return (await response.json() as { result: ApplyResult }).result;
}

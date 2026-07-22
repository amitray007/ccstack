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

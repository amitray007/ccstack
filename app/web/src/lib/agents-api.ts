import type { ApplyResult, Diff, ProvenanceSource, SkillOverrideScope, SkillSource } from "./skills-api";

export type AgentSource = SkillSource;
export interface AgentListItem {
  surface: {
    tier: "EditableConfig";
    kind: "agent";
    path: string;
    realPath: string;
    isSymlink: boolean;
    scope: "user" | "project" | "local" | "plugin" | "managed" | "added-dir";
    identity: string;
  };
  invocationName: string;
  source: AgentSource;
  frontmatter: {
    hasFrontmatter: boolean;
    name?: string;
    description?: string;
    model?: string;
    tools?: string[];
    color?: string;
    memory?: "user" | "project" | "local";
    fields: Record<string, unknown>;
    missingRequired: Array<"name" | "description">;
    pluginIgnoredFields: string[];
    effectiveTools?: string[];
  };
  isPluginAgent: boolean;
  disabled: boolean;
  denySources: ProvenanceSource[];
  duplicatePaths: string[];
}

export type AgentCreateScope = "user" | "project";
export interface AgentCreateOperation {
  action: "create";
  scope: AgentCreateScope;
  name: string;
  description: string;
}
export interface AgentCreatePreview {
  operation: AgentCreateOperation;
  filePath: string;
  diff: Diff;
  fingerprint: string;
}
export interface AgentRenameOperation {
  action: "rename";
  oldName: string;
  newName: string;
}
export interface AgentRenamePreview {
  operation: AgentRenameOperation;
  filePath: string;
  diff: Diff;
  warnings: string[];
  fingerprint: string;
}

function withQuery(path: string, params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}
async function errorMessage(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return body.error ?? fallback;
}
export async function fetchAgents(opts: { projectDir?: string; view?: "project"; includePluginId?: string } = {}) {
  const response = await fetch(withQuery("/api/agents", opts));
  if (!response.ok) throw new Error(await errorMessage(response, `Could not load agents (${response.status}).`));
  return (await response.json() as { agents: AgentListItem[] }).agents;
}
export async function fetchAgentContent(path: string, projectDir?: string) {
  const response = await fetch(withQuery(`/api/agents/${encodeURIComponent(path)}/content`, { projectDir }));
  if (!response.ok) throw new Error(await errorMessage(response, `Could not load agent (${response.status}).`));
  return (await response.json() as { content: string }).content;
}
export async function dryRunAgentContent(path: string, content: string, projectDir?: string): Promise<Diff> {
  const response = await fetch(withQuery(`/api/agents/${encodeURIComponent(path)}/content/diff`, { projectDir }), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not check agent changes (${response.status}).`));
  return (await response.json() as { diff: Diff }).diff;
}
export async function applyAgentContent(path: string, diff: Diff, projectDir?: string): Promise<ApplyResult> {
  const response = await fetch(withQuery(`/api/agents/${encodeURIComponent(path)}/content/apply`, { projectDir }), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diff }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not save agent (${response.status}).`));
  return (await response.json() as { result: ApplyResult }).result;
}
export async function previewCreateAgent(
  input: { name: string; description: string },
  opts: { scope: AgentCreateScope; projectDir?: string },
): Promise<AgentCreatePreview> {
  const response = await fetch(withQuery("/api/agents/create/diff", opts), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not prepare agent creation (${response.status}).`));
  return await response.json() as AgentCreatePreview;
}
export async function applyCreateAgent(preview: AgentCreatePreview, projectDir?: string): Promise<ApplyResult> {
  const response = await fetch(withQuery("/api/agents/create/apply", { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: preview.operation, diff: preview.diff }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not create agent (${response.status}).`));
  return (await response.json() as { result: ApplyResult }).result;
}
export async function previewRenameAgent(
  path: string,
  newName: string,
  projectDir?: string,
): Promise<AgentRenamePreview> {
  const response = await fetch(withQuery(`/api/agents/${encodeURIComponent(path)}/rename/diff`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ newName }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not prepare agent rename (${response.status}).`));
  return await response.json() as AgentRenamePreview;
}
export async function applyRenameAgent(
  path: string,
  preview: AgentRenamePreview,
  projectDir?: string,
): Promise<ApplyResult> {
  const response = await fetch(withQuery(`/api/agents/${encodeURIComponent(path)}/rename/apply`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: preview.operation, diff: preview.diff }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not rename agent (${response.status}).`));
  return (await response.json() as { result: ApplyResult }).result;
}
export async function dryRunDeleteAgent(path: string, projectDir?: string): Promise<Diff> {
  const response = await fetch(withQuery(`/api/agents/${encodeURIComponent(path)}/delete/diff`, { projectDir }), {
    method: "POST",
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not check agent deletion (${response.status}).`));
  return (await response.json() as { diff: Diff }).diff;
}
export async function applyDeleteAgent(path: string, diff: Diff, projectDir?: string): Promise<ApplyResult> {
  const response = await fetch(withQuery(`/api/agents/${encodeURIComponent(path)}/delete/apply`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diff }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, `Could not delete agent (${response.status}).`));
  return (await response.json() as { result: ApplyResult }).result;
}
async function dryRunState(url: string, enabled: boolean, opts: { scope: SkillOverrideScope; projectDir?: string }) {
  const dryRun = await fetch(withQuery(`${url}/diff`, { projectDir: opts.projectDir }), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled, scope: opts.scope }),
  });
  if (!dryRun.ok) throw new Error(await errorMessage(dryRun, `Could not check agent state (${dryRun.status}).`));
  return await dryRun.json() as { diff: Diff; affectedCount?: number };
}
async function applyState(url: string, diff: Diff, opts: { scope: SkillOverrideScope; projectDir?: string }) {
  const applied = await fetch(withQuery(`${url}/apply`, { scope: opts.scope, projectDir: opts.projectDir }), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diff }),
  });
  if (!applied.ok) throw new Error(await errorMessage(applied, `Could not update agent state (${applied.status}).`));
  return (await applied.json() as { result: ApplyResult }).result;
}
export function dryRunAgentState(path: string, enabled: boolean, opts: { scope: SkillOverrideScope; projectDir?: string }) {
  return dryRunState(`/api/agents/${encodeURIComponent(path)}/state`, enabled, opts);
}
export function applyAgentState(path: string, diff: Diff, opts: { scope: SkillOverrideScope; projectDir?: string }) {
  return applyState(`/api/agents/${encodeURIComponent(path)}/state`, diff, opts);
}
export function dryRunAgentSourceState(key: string, enabled: boolean, opts: { scope: SkillOverrideScope; projectDir?: string }) {
  return dryRunState(`/api/agent-sources/${encodeURIComponent(key)}/state`, enabled, opts);
}
export function applyAgentSourceState(key: string, diff: Diff, opts: { scope: SkillOverrideScope; projectDir?: string }) {
  return applyState(`/api/agent-sources/${encodeURIComponent(key)}/state`, diff, opts);
}

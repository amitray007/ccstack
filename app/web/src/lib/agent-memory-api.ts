export type AgentMemoryScope = "user" | "project" | "local";
export type AgentMemoryStatus = "linked" | "empty" | "orphan" | "ambiguous" | "scope-mismatch";

export interface AgentMemoryAgentRef {
  invocationName: string;
  path: string;
  sourceKind: "personal" | "project" | "plugin";
  configuredScope?: AgentMemoryScope;
}

export interface AgentMemoryFile {
  id: string;
  name: string;
  relativePath: string;
  path: string;
  bytes: number;
  modifiedAt: string;
  markdown: boolean;
  previewLimited: boolean;
  surface: {
    tier: "RuntimeClaudeWritten";
    kind: "agent-memory";
    path: string;
    realPath: string;
    isSymlink: boolean;
    scope: AgentMemoryScope;
    identity: string;
  };
}

export interface AgentMemoryRecord {
  id: string;
  agentName: string;
  scope: AgentMemoryScope;
  path: string;
  exists: boolean;
  status: AgentMemoryStatus;
  agents: AgentMemoryAgentRef[];
  files: AgentMemoryFile[];
  totalBytes: number;
  diagnostics: string[];
}

export interface AgentMemoryInventory {
  records: AgentMemoryRecord[];
  issues: string[];
  previewLimitBytes: number;
}

export async function fetchAgentMemory(view: "user" | "project", projectDir?: string) {
  const response = await fetch(`/api/agent-memory?${params(view, projectDir)}`);
  if (!response.ok) throw new Error("Could not load agent memory.");
  return await response.json() as AgentMemoryInventory;
}

export async function fetchAgentMemoryContent(
  id: string,
  view: "user" | "project",
  projectDir?: string,
) {
  const response = await fetch(`/api/agent-memory/${encodeURIComponent(id)}/content?${params(view, projectDir)}`);
  if (!response.ok) throw new Error("Could not read this agent-memory file.");
  return await response.json() as {
    file: AgentMemoryFile;
    content: string;
    truncated: boolean;
    totalBytes: number;
    bytesRead: number;
    changedDuringRead: boolean;
    previewLimitBytes: number;
  };
}

function params(view: "user" | "project", projectDir?: string) {
  const query = new URLSearchParams({ view });
  if (projectDir) query.set("projectDir", projectDir);
  return query.toString();
}

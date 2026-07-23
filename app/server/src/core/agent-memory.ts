import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import type { AgentListItem } from "./agents";
import type { Surface } from "./surface";

export type AgentMemoryScope = "user" | "project" | "local";
export type AgentMemoryStatus =
  | "linked"
  | "empty"
  | "orphan"
  | "ambiguous"
  | "scope-mismatch";

export interface AgentMemoryAgentRef {
  invocationName: string;
  path: string;
  sourceKind: AgentListItem["source"]["kind"];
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
  surface: Surface<"RuntimeClaudeWritten">;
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

export const AGENT_MEMORY_PREVIEW_LIMIT = 512 * 1024;

export function listAgentMemory(input: {
  userDir: string;
  projectDir?: string;
  view?: string;
  agents: AgentListItem[];
}): AgentMemoryInventory {
  const roots = memoryRoots(input);
  const records = new Map<string, AgentMemoryRecord>();

  for (const root of roots) {
    for (const entry of safeReadDir(root.path)) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const directoryPath = join(root.path, entry.name);
      records.set(recordKey(root.scope, entry.name), buildRecord({
        directoryPath,
        agentName: entry.name,
        scope: root.scope,
        agents: matchingAgents(input.agents, entry.name),
      }));
    }
  }

  for (const agent of input.agents) {
    const scope = agent.frontmatter.memory;
    if (!scope || !roots.some((root) => root.scope === scope)) continue;
    const key = recordKey(scope, agent.invocationName);
    if (records.has(key)) continue;
    const root = roots.find((candidate) => candidate.scope === scope);
    if (!root) continue;
    records.set(key, buildRecord({
      directoryPath: join(root.path, agent.invocationName),
      agentName: agent.invocationName,
      scope,
      agents: matchingAgents(input.agents, agent.invocationName),
    }));
  }

  const result = [...records.values()].sort((a, b) =>
    scopeOrder(a.scope) - scopeOrder(b.scope) || a.agentName.localeCompare(b.agentName));
  return {
    records: result,
    issues: result.flatMap((record) => record.diagnostics.map((diagnostic) =>
      `${record.agentName}: ${diagnostic}`)),
    previewLimitBytes: AGENT_MEMORY_PREVIEW_LIMIT,
  };
}

export function readAgentMemoryContent(
  input: Parameters<typeof listAgentMemory>[0],
  id: string,
) {
  const inventory = listAgentMemory(input);
  const file = inventory.records.flatMap((record) => record.files)
    .find((candidate) => candidate.id === id);
  if (!file || !existsSync(file.path)) {
    throw new Error("That agent-memory file no longer exists.");
  }
  const before = statSync(file.path);
  const buffer = readFileSync(file.path);
  const after = statSync(file.path);
  const limited = buffer.byteLength > AGENT_MEMORY_PREVIEW_LIMIT;
  return {
    file,
    content: buffer.subarray(0, AGENT_MEMORY_PREVIEW_LIMIT).toString("utf8"),
    truncated: limited,
    totalBytes: buffer.byteLength,
    bytesRead: Math.min(buffer.byteLength, AGENT_MEMORY_PREVIEW_LIMIT),
    changedDuringRead: before.size !== after.size || before.mtimeMs !== after.mtimeMs,
    previewLimitBytes: AGENT_MEMORY_PREVIEW_LIMIT,
  };
}

function memoryRoots(input: {
  userDir: string;
  projectDir?: string;
  view?: string;
}) {
  if (input.view === "project" && input.projectDir) {
    return [
      { scope: "project" as const, path: join(input.projectDir, ".claude", "agent-memory") },
      { scope: "local" as const, path: join(input.projectDir, ".claude", "agent-memory-local") },
    ];
  }
  return [{ scope: "user" as const, path: join(input.userDir, "agent-memory") }];
}

function matchingAgents(
  agents: AgentListItem[],
  agentName: string,
) {
  return agents
    .filter((agent) => agent.invocationName === agentName)
    .map((agent) => ({
      invocationName: agent.invocationName,
      path: agent.surface.path,
      sourceKind: agent.source.kind,
      configuredScope: agent.frontmatter.memory,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

function buildRecord(input: {
  directoryPath: string;
  agentName: string;
  scope: AgentMemoryScope;
  agents: AgentMemoryAgentRef[];
}): AgentMemoryRecord {
  const exists = isDirectory(input.directoryPath);
  const files = exists ? collectFiles(input.directoryPath, input.scope, input.agentName) : [];
  const status: AgentMemoryStatus = !exists
    ? "empty"
    : input.agents.length > 1
      ? "ambiguous"
      : input.agents.length === 0
        ? "orphan"
        : input.agents[0]?.configuredScope === input.scope
          ? "linked"
          : "scope-mismatch";
  const diagnostics: string[] = [];
  if (status === "empty") diagnostics.push("Memory is configured, but Claude has not created this directory yet.");
  if (status === "orphan") diagnostics.push("No matching agent definition was found for this memory directory.");
  if (status === "ambiguous") diagnostics.push("Multiple agent definitions share this invocation name.");
  if (status === "scope-mismatch") {
    diagnostics.push("A matching agent exists, but it is not configured to use this memory scope.");
  }
  if (files.some((file) => file.previewLimited)) {
    diagnostics.push(`One or more files exceed ccstack's ${formatBytes(AGENT_MEMORY_PREVIEW_LIMIT)} preview limit.`);
  }
  return {
    id: idFor(`record:${input.scope}:${input.directoryPath}`),
    agentName: input.agentName,
    scope: input.scope,
    path: input.directoryPath,
    exists,
    status,
    agents: input.agents,
    files,
    totalBytes: files.reduce((total, file) => total + file.bytes, 0),
    diagnostics,
  };
}

function collectFiles(
  root: string,
  scope: AgentMemoryScope,
  agentName: string,
) {
  const files: AgentMemoryFile[] = [];
  const resolvedRoot = resolve(root);
  const rootPrefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  const walk = (directory: string) => {
    for (const entry of safeReadDir(directory)) {
      if (entry.isSymbolicLink()) continue;
      const path = join(directory, entry.name);
      const resolvedPath = resolve(path);
      if (!resolvedPath.startsWith(rootPrefix)) continue;
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!entry.isFile()) continue;
      const stats = safeStat(path);
      if (!stats) continue;
      const relativePath = relative(root, path);
      files.push({
        id: idFor(path),
        name: basename(path),
        relativePath,
        path,
        bytes: stats.size,
        modifiedAt: stats.mtime.toISOString(),
        markdown: [".md", ".mdx", ".markdown"].includes(extname(path).toLowerCase()),
        previewLimited: stats.size > AGENT_MEMORY_PREVIEW_LIMIT,
        surface: {
          tier: "RuntimeClaudeWritten",
          kind: "agent-memory",
          path,
          realPath: path,
          isSymlink: false,
          scope,
          identity: `${agentName}/${relativePath}`,
        },
      });
    }
  };
  walk(root);
  return files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

function isDirectory(path: string) {
  try {
    return statSync(path).isDirectory() && !lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function safeReadDir(path: string) {
  try {
    return readdirSync(path, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function safeStat(path: string) {
  try {
    return statSync(path);
  } catch {
    return undefined;
  }
}

function recordKey(scope: AgentMemoryScope, agentName: string) {
  return `${scope}\0${agentName}`;
}

function scopeOrder(scope: AgentMemoryScope) {
  return scope === "user" ? 0 : scope === "project" ? 1 : 2;
}

function idFor(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function formatBytes(bytes: number) {
  return `${Math.round(bytes / 1024)} KB`;
}

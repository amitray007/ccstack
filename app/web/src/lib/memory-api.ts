import {
  applySettingsOperation,
  previewSettingsOperation,
  type SettingsMutationPreview,
} from "./settings-operations-api";
import type { EditableSettingsScope } from "./hooks-api";

export type MemoryKind = "claude" | "claude-config" | "local" | "rule" | "nested" | "auto-index" | "auto-topic";
export interface MemoryListItem {
  id: string;
  name: string;
  path: string;
  kind: MemoryKind;
  sourceLabel: string;
  editable: boolean;
  runtimeOwned: boolean;
  enabled: boolean;
  excludedBy?: string;
  conditionalPaths: string[];
  lines: number;
  bytes: number;
  startupLoaded: boolean;
  loadNote: string;
  meter?: { lines: number; maxLines: number; bytes: number; maxBytes: number; truncated: boolean };
}
export interface MemoryInventory {
  files: MemoryListItem[];
  autoMemoryEnabled: boolean;
  autoMemorySource?: string;
  issues: string[];
}
export interface MemoryImportRecord {
  sourcePath: string;
  raw: string;
  requestedPath: string;
  targetPath: string;
  depth: number;
  status: "expanded" | "external-unapproved" | "missing" | "unreadable" | "cycle" | "depth-limit";
  external?: boolean;
}
export interface MemoryImportDiagnostic {
  code: "external-unapproved" | "missing" | "unreadable" | "cycle" | "depth-limit";
  message: string;
  sourcePath: string;
  raw: string;
  requestedPath: string;
  targetPath: string;
  depth: number;
}
export interface MemoryImportResolution {
  source: string;
  expanded: string;
  imports: MemoryImportRecord[];
  diagnostics: MemoryImportDiagnostic[];
}
export type EffectiveMemoryKind =
  | "managed-file" | "managed-inline" | "user-rule" | "user" | "ancestor"
  | "project-config" | "project-rule" | "auto-memory";
export interface EffectiveMemoryBlock {
  id: string;
  kind: EffectiveMemoryKind;
  label: string;
  path?: string;
  content: string;
  bytes: number;
  estimatedTokens: number;
  conditionalPaths: string[];
  imports: MemoryImportRecord[];
  diagnostics: MemoryImportDiagnostic[];
  truncated: boolean;
}
export interface EffectiveMemoryPreview {
  directory?: string;
  projectRoot?: string;
  startup: EffectiveMemoryBlock[];
  onDemand: EffectiveMemoryBlock[];
  excluded: Array<{ path: string; pattern: string }>;
  approval: {
    state: "not-applicable" | "not-required" | "approved" | "pending" | "declined" | "unknown";
    approved?: boolean;
    warningShown?: boolean;
    source: string;
  };
  totals: { blocks: number; bytes: number; estimatedTokens: number };
  assumptions: string[];
}
export type MemoryMutationOperation =
  | { action: "create"; scope: EditableSettingsScope; kind: "claude" | "claude-config" | "local" | "rule"; relativePath?: string; content: string }
  | { action: "update"; id: string; content: string }
  | { action: "delete"; id: string }
  | { action: "set-enabled"; id: string; scope: EditableSettingsScope; enabled: boolean }
  | { action: "set-auto-memory"; scope: EditableSettingsScope; enabled?: boolean };

export async function fetchMemory(view: "user" | "project", projectDir?: string) {
  const response = await fetch(`/api/memory?${params(view, projectDir)}`);
  if (!response.ok) throw new Error("Could not load memory files.");
  return await response.json() as MemoryInventory;
}
export async function fetchMemoryContent(id: string, view: "user" | "project", projectDir?: string) {
  const response = await fetch(`/api/memory/${encodeURIComponent(id)}/content?${params(view, projectDir)}`);
  if (!response.ok) throw new Error("Could not read this memory file.");
  return await response.json() as {
    item: MemoryListItem;
    content: string;
    resolution?: MemoryImportResolution;
  };
}
export async function fetchEffectiveMemory(
  view: "user" | "project",
  projectDir?: string,
  directory?: string,
) {
  const query = new URLSearchParams({ view });
  if (projectDir) query.set("projectDir", projectDir);
  if (directory?.trim()) query.set("directory", directory.trim());
  const response = await fetch(`/api/memory/effective?${query}`);
  const body = await response.json().catch(() => undefined) as EffectiveMemoryPreview | { error?: string } | undefined;
  if (!response.ok) throw new Error(body && "error" in body && body.error ? body.error : "Could not assemble effective memory.");
  return body as EffectiveMemoryPreview;
}
export function previewMemoryOperation(operation: MemoryMutationOperation, view: "user" | "project", projectDir?: string) {
  return previewSettingsOperation<MemoryMutationOperation>(`/api/memory/operations/preview?view=${view}`, operation, projectDir);
}
export function applyMemoryOperation(preview: SettingsMutationPreview<MemoryMutationOperation>, view: "user" | "project", projectDir?: string) {
  return applySettingsOperation(`/api/memory/operations/apply?view=${view}`, preview, projectDir);
}
function params(view: "user" | "project", projectDir?: string) {
  const query = new URLSearchParams({ view });
  if (projectDir) query.set("projectDir", projectDir);
  return query.toString();
}

import type { ProvenanceSource } from "./skills-api";
import type { SettingsMutationPreview } from "./settings-operations-api";
import { applySettingsOperation, previewSettingsOperation } from "./settings-operations-api";

export type WorktreeScope = "user" | "project" | "local";
export type WorktreeSettingKey =
  | "baseRef"
  | "bgIsolation"
  | "symlinkDirectories"
  | "sparsePaths";

export interface WorktreeSettingSource {
  source: ProvenanceSource;
  label: string;
  scope?: WorktreeScope;
  editable: boolean;
  value: Partial<Record<WorktreeSettingKey, unknown>>;
}
export interface WorktreePattern {
  pattern: string;
  line: number;
  status: "eligible" | "tracked" | "not-ignored" | "unchecked";
  detail: string;
}
export interface RuntimeWorktree {
  path: string;
  head?: string;
  branch?: string;
  bare: boolean;
  detached: boolean;
  prunable?: string;
  standardClaudeDirectory: boolean;
}
export interface WorktreeInventory {
  view: "user" | "project";
  projectDir?: string;
  settings: WorktreeSettingSource[];
  effective: {
    baseRef: "fresh" | "head";
    bgIsolation: "worktree" | "none";
    baseRefSource?: ProvenanceSource;
    bgIsolationSource?: ProvenanceSource;
  };
  include?: {
    path: string;
    exists: boolean;
    content: string;
    patterns: WorktreePattern[];
    bypassedByHook: boolean;
  };
  runtime: RuntimeWorktree[];
  runtimeDirectory?: string;
  runtimeDirectoryIgnored?: boolean;
  hasOrigin?: boolean;
  issues: string[];
  configuredCount: number;
}
export type WorktreeMutationOperation =
  | { action: "set-include"; content: string }
  | { action: "remove-include" }
  | {
    action: "set-setting";
    scope: WorktreeScope;
    key: WorktreeSettingKey;
    value: unknown;
  }
  | {
    action: "remove-setting";
    scope: WorktreeScope;
    key: WorktreeSettingKey;
  };
export interface WorktreeMutationPreview extends SettingsMutationPreview<WorktreeMutationOperation> {
  warnings: string[];
}

export async function fetchWorktrees(
  view: "user" | "project",
  projectDir?: string,
): Promise<WorktreeInventory> {
  const params = new URLSearchParams({ view });
  if (projectDir) params.set("projectDir", projectDir);
  const response = await fetch(`/api/worktrees?${params.toString()}`);
  if (!response.ok) throw new Error(`GET /api/worktrees failed: ${response.status}`);
  return await response.json() as WorktreeInventory;
}
export function previewWorktreeMutation(
  operation: WorktreeMutationOperation,
  projectDir?: string,
): Promise<WorktreeMutationPreview> {
  return previewSettingsOperation(
    "/api/worktrees/operations/preview",
    operation,
    projectDir,
  ) as Promise<WorktreeMutationPreview>;
}
export function applyWorktreeMutation(
  preview: WorktreeMutationPreview,
  projectDir?: string,
) {
  return applySettingsOperation("/api/worktrees/operations/apply", preview, projectDir);
}

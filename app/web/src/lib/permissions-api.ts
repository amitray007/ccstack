import {
  applySettingsOperation,
  previewSettingsOperation,
  type SettingsMutationPreview,
} from "./settings-operations-api";
import type { EditableSettingsScope } from "./hooks-api";

export type PermissionBucket = "allow" | "ask" | "deny";
export type PermissionMode = "default" | "acceptEdits" | "plan" | "auto" | "dontAsk" | "bypassPermissions";

export interface PermissionRuleItem {
  id: string;
  bucket: PermissionBucket;
  rule: string;
  source: string;
  sourceLabel: string;
  path?: string;
  index: number;
  editable: boolean;
  active: boolean;
  inactiveReason?: string;
  issues: string[];
  operationTarget?: { scope: EditableSettingsScope; index: number };
}

export interface PermissionsInventory {
  rules: PermissionRuleItem[];
  mode: PermissionMode;
  modeSource?: string;
  trusted?: boolean;
  additionalDirectories: string[];
  issues: string[];
}

export type PermissionMutationOperation =
  | { action: "create"; scope: EditableSettingsScope; bucket: PermissionBucket; rule: string }
  | { action: "update"; scope: EditableSettingsScope; bucket: PermissionBucket; index: number; rule: string }
  | { action: "delete"; scope: EditableSettingsScope; bucket: PermissionBucket; index: number }
  | { action: "set-mode"; scope: EditableSettingsScope; mode?: PermissionMode };

export async function fetchPermissions(view: "user" | "project", projectDir?: string) {
  const params = new URLSearchParams({ view });
  if (projectDir) params.set("projectDir", projectDir);
  const response = await fetch(`/api/permissions?${params.toString()}`);
  if (!response.ok) throw new Error("Could not load permissions.");
  return await response.json() as PermissionsInventory;
}

export function previewPermissionOperation(operation: PermissionMutationOperation, projectDir?: string) {
  return previewSettingsOperation<PermissionMutationOperation>(
    "/api/permissions/operations/preview",
    operation,
    projectDir,
  );
}

export function applyPermissionOperation(
  preview: SettingsMutationPreview<PermissionMutationOperation>,
  projectDir?: string,
) {
  return applySettingsOperation(
    "/api/permissions/operations/apply",
    preview,
    projectDir,
  );
}

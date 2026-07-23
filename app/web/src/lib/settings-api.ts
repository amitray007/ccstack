import {
  applySettingsOperation,
  previewSettingsOperation,
  type SettingsMutationPreview,
} from "./settings-operations-api";
import type { EditableSettingsScope } from "./hooks-api";

export type SettingsEffect =
  | "live"
  | "reload-plugins"
  | "model-command"
  | "clear"
  | "new-session"
  | "startup"
  | "next-worktree"
  | "none"
  | "unknown";

export interface SettingsCatalogItem {
  key: string;
  label: string;
  description: string;
  category: string;
  effect: SettingsEffect;
  managedOnly: boolean;
  genericEditable: boolean;
  unavailableScopes: EditableSettingsScope[];
  dedicatedSurface?: string;
}

export interface SettingsSourceFile {
  source: string;
  label: string;
  scope?: EditableSettingsScope;
  path: string;
  editable: boolean;
  exists: boolean;
  parseError?: string;
  configuredKeys: number;
}

export interface SettingsSourceValue {
  source: string;
  label: string;
  scope?: EditableSettingsScope;
  path: string;
  editable: boolean;
  value: unknown;
  effective: boolean;
}

export interface SettingsListItem extends SettingsCatalogItem {
  configured: true;
  value: unknown;
  valueHidden: boolean;
  mergeClass: string;
  winningSource?: string;
  contributingSources: string[];
  sources: SettingsSourceValue[];
  issues: string[];
}

export interface SettingsInventory {
  view: "user" | "project";
  settings: SettingsListItem[];
  catalog: SettingsCatalogItem[];
  files: SettingsSourceFile[];
  configuredCount: number;
  issues: string[];
}

export type SettingsMutationOperation =
  | { action: "set"; scope: EditableSettingsScope; key: string; value: unknown }
  | { action: "remove"; scope: EditableSettingsScope; key: string };

export async function fetchSettings(view: "user" | "project", projectDir?: string) {
  const query = new URLSearchParams({ view });
  if (projectDir) query.set("projectDir", projectDir);
  const response = await fetch(`/api/settings?${query.toString()}`);
  if (!response.ok) throw new Error("Could not load settings.");
  return await response.json() as SettingsInventory;
}

export function previewSettingsMutation(
  operation: SettingsMutationOperation,
  projectDir?: string,
) {
  return previewSettingsOperation<SettingsMutationOperation>(
    "/api/settings/operations/preview",
    operation,
    projectDir,
  );
}

export function applySettingsMutation(
  preview: SettingsMutationPreview<SettingsMutationOperation>,
  projectDir?: string,
) {
  return applySettingsOperation(
    "/api/settings/operations/apply",
    preview,
    projectDir,
  );
}

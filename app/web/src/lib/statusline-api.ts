import {
  applySettingsOperation,
  previewSettingsOperation,
  type SettingsMutationPreview,
} from "./settings-operations-api";
import type { EditableSettingsScope } from "./hooks-api";

export interface StatuslineSourceValue {
  source: string;
  sourceLabel: string;
  scope?: EditableSettingsScope;
  path?: string;
  value: unknown;
  winner: boolean;
}
export interface StatuslineItem {
  key: "statusLine" | "subagentStatusLine";
  label: string;
  configured: boolean;
  command?: string;
  padding?: number;
  refreshInterval?: number;
  hideVimModeIndicator?: boolean;
  sources: StatuslineSourceValue[];
  winningSource?: string;
  issues: string[];
  timing: string;
}
export interface StatuslineInventory {
  items: StatuslineItem[];
  executionDisabled: boolean;
  executionDisabledSource?: string;
  issues: string[];
}
export type StatuslineMutationOperation = {
  action: "set" | "remove";
  scope: EditableSettingsScope;
  key: StatuslineItem["key"];
  value?: {
    type: "command";
    command: string;
    padding?: number;
    refreshInterval?: number;
    hideVimModeIndicator?: boolean;
  };
};
export async function fetchStatusline(view: "user" | "project", projectDir?: string) {
  const query = new URLSearchParams({ view });
  if (projectDir) query.set("projectDir", projectDir);
  const response = await fetch(`/api/statusline?${query}`);
  if (!response.ok) throw new Error("Could not load statusline configuration.");
  return await response.json() as StatuslineInventory;
}
export function previewStatuslineOperation(operation: StatuslineMutationOperation, projectDir?: string) {
  return previewSettingsOperation<StatuslineMutationOperation>("/api/statusline/operations/preview", operation, projectDir);
}
export function applyStatuslineOperation(preview: SettingsMutationPreview<StatuslineMutationOperation>, projectDir?: string) {
  return applySettingsOperation("/api/statusline/operations/apply", preview, projectDir);
}

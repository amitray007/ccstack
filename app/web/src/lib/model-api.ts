import {
  applySettingsOperation,
  previewSettingsOperation,
  type SettingsMutationPreview,
} from "./settings-operations-api";
import type { EditableSettingsScope } from "./hooks-api";

export type ModelKey = "model" | "fallbackModel" | "advisorModel" | "effortLevel" | "alwaysThinkingEnabled" | "fastMode" | "availableModels" | "modelOverrides";
export interface ModelSourceValue {
  source: string;
  sourceLabel: string;
  scope?: EditableSettingsScope;
  path?: string;
  value: unknown;
  winner: boolean;
}
export interface ModelSettingItem {
  key: ModelKey;
  value: unknown;
  winningSource?: string;
  sources: ModelSourceValue[];
  timing: "live" | "model-command" | "new-session";
  note: string;
  editable: boolean;
}
export interface ModelInventory {
  settings: ModelSettingItem[];
  effectiveModelKnown: false;
  runningModelNote: string;
  issues: string[];
}
export type ModelMutationOperation = {
  action: "set" | "remove";
  scope: EditableSettingsScope;
  key: ModelKey;
  value?: unknown;
};
export async function fetchModel(view: "user" | "project", projectDir?: string) {
  const query = new URLSearchParams({ view });
  if (projectDir) query.set("projectDir", projectDir);
  const response = await fetch(`/api/model?${query.toString()}`);
  if (!response.ok) throw new Error("Could not load model settings.");
  return await response.json() as ModelInventory;
}
export function previewModelOperation(operation: ModelMutationOperation, projectDir?: string) {
  return previewSettingsOperation<ModelMutationOperation>("/api/model/operations/preview", operation, projectDir);
}
export function applyModelOperation(preview: SettingsMutationPreview<ModelMutationOperation>, projectDir?: string) {
  return applySettingsOperation("/api/model/operations/apply", preview, projectDir);
}

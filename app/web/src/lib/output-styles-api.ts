import {
  applySettingsOperation,
  previewSettingsOperation,
  type SettingsMutationPreview,
} from "./settings-operations-api";

export interface OutputStyleItem {
  id: string;
  name: string;
  fileName?: string;
  description: string;
  path?: string;
  source: "built-in" | "user" | "project";
  sourceLabel: string;
  editable: boolean;
  selected: boolean;
  keepCodingInstructions: boolean;
  forceForPlugin: boolean;
  bytes?: number;
  issues: string[];
}
export interface OutputStyleInventory {
  styles: OutputStyleItem[];
  selectedName: string;
  selectedSource?: string;
  issues: string[];
}
export type OutputStyleMutationOperation =
  | { action: "create"; scope: "user" | "project"; fileName: string; content: string }
  | { action: "update"; id: string; content: string }
  | { action: "delete"; id: string }
  | { action: "select"; scope: "user" | "project"; name?: string };
export async function fetchOutputStyles(view: "user" | "project", projectDir?: string) {
  const query = params(view, projectDir);
  const response = await fetch(`/api/output-styles?${query}`);
  if (!response.ok) throw new Error("Could not load output styles.");
  return await response.json() as OutputStyleInventory;
}
export async function fetchOutputStyleContent(id: string, view: "user" | "project", projectDir?: string) {
  const response = await fetch(`/api/output-styles/${encodeURIComponent(id)}/content?${params(view, projectDir)}`);
  if (!response.ok) throw new Error("Could not load this output style.");
  return await response.json() as { item: OutputStyleItem; content: string };
}
export function previewOutputStyleOperation(operation: OutputStyleMutationOperation, view: "user" | "project", projectDir?: string) {
  return previewSettingsOperation<OutputStyleMutationOperation>(`/api/output-styles/operations/preview?view=${view}`, operation, projectDir);
}
export function applyOutputStyleOperation(preview: SettingsMutationPreview<OutputStyleMutationOperation>, view: "user" | "project", projectDir?: string) {
  return applySettingsOperation(`/api/output-styles/operations/apply?view=${view}`, preview, projectDir);
}
function params(view: "user" | "project", projectDir?: string) {
  const query = new URLSearchParams({ view });
  if (projectDir) query.set("projectDir", projectDir);
  return query.toString();
}

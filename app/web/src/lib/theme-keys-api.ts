import {
  applySettingsOperation,
  previewSettingsOperation,
  type SettingsMutationPreview,
} from "./settings-operations-api";

export interface ThemeItem {
  id: string;
  slug: string;
  name: string;
  base?: string;
  path: string;
  editable: boolean;
  selected: boolean;
  overrideCount: number;
  issues: string[];
}
export interface KeybindingIssue {
  severity: "error" | "warning";
  context?: string;
  keystroke?: string;
  message: string;
}
export interface KeybindingsInventory {
  path: string;
  exists: boolean;
  blockCount: number;
  bindingCount: number;
  issues: KeybindingIssue[];
  content: string;
}
export interface ThemeKeysInventory {
  themes: ThemeItem[];
  activeTheme: string;
  activeThemeSource?: string;
  keybindings: KeybindingsInventory;
  globalOnly: true;
  issues: string[];
}
export type ThemeKeysMutationOperation =
  | { action: "create-theme"; slug: string; content: string }
  | { action: "update-theme"; id: string; content: string }
  | { action: "delete-theme"; id: string }
  | { action: "select-theme"; theme?: string }
  | { action: "update-keybindings"; content: string }
  | { action: "delete-keybindings" };
export async function fetchThemeKeys() {
  const response = await fetch("/api/theme-keys");
  if (!response.ok) throw new Error("Could not load themes and keybindings.");
  return await response.json() as ThemeKeysInventory;
}
export async function fetchThemeContent(id: string) {
  const response = await fetch(`/api/theme-keys/themes/${encodeURIComponent(id)}/content`);
  if (!response.ok) throw new Error("Could not load this theme.");
  return await response.json() as { theme: ThemeItem; content: string };
}
export function previewThemeKeysOperation(operation: ThemeKeysMutationOperation) {
  return previewSettingsOperation<ThemeKeysMutationOperation>("/api/theme-keys/operations/preview", operation);
}
export function applyThemeKeysOperation(preview: SettingsMutationPreview<ThemeKeysMutationOperation>) {
  return applySettingsOperation("/api/theme-keys/operations/apply", preview);
}

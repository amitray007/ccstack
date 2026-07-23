import {
  applySettingsOperation,
  previewSettingsOperation,
  type SettingsMutationPreview,
} from "./settings-operations-api";

export type EditableSettingsScope = "user" | "project" | "local";
export type HookHandlerType = "command" | "prompt" | "agent" | "http" | "mcp_tool";

export interface HookHandlerView {
  type: HookHandlerType;
  command?: string;
  prompt?: string;
  url?: string;
  server?: string;
  tool?: string;
  timeout?: number;
  if?: string;
  statusMessage?: string;
  async?: boolean;
  headerNames?: string[];
  allowedEnvVars?: string[];
  hasHiddenFields: boolean;
}

export interface HookListItem {
  id: string;
  event: string;
  matcher?: string;
  handler: HookHandlerView;
  source: {
    kind: "settings" | "plugin";
    label: string;
    provenance?: string;
    path?: string;
    pluginId?: string;
  };
  editable: boolean;
  effect: "live" | "reload-plugins";
  operationTarget?: {
    scope: EditableSettingsScope;
    groupIndex: number;
    handlerIndex: number;
  };
  issues: string[];
}

export interface HooksInventory {
  hooks: HookListItem[];
  disableAllHooks: boolean;
  disableAllSource?: string;
  issues: string[];
}

export type HookMutationOperation =
  | {
      action: "create";
      scope: EditableSettingsScope;
      event: string;
      matcher?: string;
      handler: Record<string, unknown>;
    }
  | {
      action: "update";
      scope: EditableSettingsScope;
      event: string;
      groupIndex: number;
      handlerIndex: number;
      handler: Record<string, unknown>;
    }
  | {
      action: "delete";
      scope: EditableSettingsScope;
      event: string;
      groupIndex: number;
      handlerIndex: number;
    }
  | {
      action: "set-all-enabled";
      scope: EditableSettingsScope;
      enabled: boolean;
    };

export async function fetchHooks(view: "user" | "project", projectDir?: string) {
  const params = new URLSearchParams({ view });
  if (projectDir) params.set("projectDir", projectDir);
  const response = await fetch(`/api/hooks?${params.toString()}`);
  if (!response.ok) throw new Error("Could not load hooks.");
  return await response.json() as HooksInventory;
}

export function previewHookOperation(operation: HookMutationOperation, projectDir?: string) {
  return previewSettingsOperation<HookMutationOperation>(
    "/api/hooks/operations/preview",
    operation,
    projectDir,
  );
}

export function applyHookOperation(
  preview: SettingsMutationPreview<HookMutationOperation>,
  projectDir?: string,
) {
  return applySettingsOperation(
    "/api/hooks/operations/apply",
    preview,
    projectDir,
  );
}

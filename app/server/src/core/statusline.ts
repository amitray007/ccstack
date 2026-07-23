import { computeEffectiveKey, type ProvenanceSource, type SourcedSettings } from "./effective-config";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
  settingsPathFor,
  type EditableSettingsScope,
} from "./settings-operations";

export type StatuslineKey = "statusLine" | "subagentStatusLine";

export interface StatuslineSourceValue {
  source: ProvenanceSource;
  sourceLabel: string;
  scope?: EditableSettingsScope;
  path?: string;
  value: unknown;
  winner: boolean;
}

export interface StatuslineItem {
  key: StatuslineKey;
  label: string;
  configured: boolean;
  command?: string;
  padding?: number;
  refreshInterval?: number;
  hideVimModeIndicator?: boolean;
  sources: StatuslineSourceValue[];
  winningSource?: ProvenanceSource;
  issues: string[];
  timing: string;
}

export interface StatuslineInventory {
  items: StatuslineItem[];
  executionDisabled: boolean;
  executionDisabledSource?: ProvenanceSource;
  issues: string[];
}

export type StatuslineMutationOperation = {
  action: "set" | "remove";
  scope: EditableSettingsScope;
  key: StatuslineKey;
  value?: {
    type: "command";
    command: string;
    padding?: number;
    refreshInterval?: number;
    hideVimModeIndicator?: boolean;
  };
};

export function listStatuslines(input: {
  userDir: string;
  projectDir?: string;
  settingsSources: SourcedSettings[];
}): StatuslineInventory {
  const disabled = computeEffectiveKey(input.settingsSources, "disableAllHooks");
  const items = (["statusLine", "subagentStatusLine"] as const).map((key) => {
    const effective = computeEffectiveKey(input.settingsSources, key);
    const value = record(effective.value);
    const issues: string[] = [];
    if (value && value.type !== "command") issues.push("Only command statuslines are supported by Claude Code.");
    if (value && (typeof value.command !== "string" || !value.command.trim())) issues.push("Command is missing.");
    if (key === "subagentStatusLine" && (
      value?.padding !== undefined
      || value?.refreshInterval !== undefined
      || value?.hideVimModeIndicator !== undefined
    )) {
      issues.push("Subagent statusline ignores main-statusline display options.");
    }
    if (disabled.value === true && value) issues.push("Execution is disabled by disableAllHooks.");
    const sources = input.settingsSources
      .filter((source) => source.value[key] !== undefined)
      .map((source) => {
        const scope = scopeFor(source.source);
        return {
          source: source.source,
          sourceLabel: sourceLabel(source.source),
          scope,
          path: scope ? settingsPathFor(input.userDir, input.projectDir, scope) : undefined,
          value: source.value[key],
          winner: source.source === effective.winningSource,
        } satisfies StatuslineSourceValue;
      });
    return {
      key,
      label: key === "statusLine" ? "Main statusline" : "Subagent statusline",
      configured: Boolean(value),
      command: typeof value?.command === "string" ? value.command : undefined,
      padding: number(value?.padding),
      refreshInterval: number(value?.refreshInterval),
      hideVimModeIndicator: typeof value?.hideVimModeIndicator === "boolean"
        ? value.hideVimModeIndicator
        : undefined,
      sources,
      winningSource: effective.winningSource,
      issues,
      timing: "Applies on the next status update; no restart required.",
    } satisfies StatuslineItem;
  });
  return {
    items,
    executionDisabled: disabled.value === true,
    executionDisabledSource: disabled.winningSource,
    issues: disabled.value === true
      ? ["disableAllHooks is enabled, so Claude does not execute statusline commands."]
      : [],
  };
}

export function parseStatuslineMutationOperation(value: unknown): StatuslineMutationOperation {
  const raw = record(value) ?? {};
  const action = raw?.action;
  const scope = editableScope(raw?.scope);
  const key = statuslineKey(raw?.key);
  if ((action !== "set" && action !== "remove") || !scope || !key) {
    throw new Error("Statusline action, setting, and editable scope are required.");
  }
  if (action === "remove") return { action, scope, key };
  const input = record(raw.value);
  if (input?.type !== "command" || typeof input.command !== "string" || !input.command.trim()) {
    throw new Error("A non-empty statusline command is required.");
  }
  const output: NonNullable<StatuslineMutationOperation["value"]> = {
    type: "command",
    command: input.command.trim(),
  };
  if (key === "statusLine") {
    const padding = optionalInteger(input.padding, 0);
    const refreshInterval = optionalInteger(input.refreshInterval, 1);
    if (padding !== undefined) output.padding = padding;
    if (refreshInterval !== undefined) output.refreshInterval = refreshInterval;
    if (input.hideVimModeIndicator !== undefined) {
      if (typeof input.hideVimModeIndicator !== "boolean") {
        throw new Error("hideVimModeIndicator must be on or off.");
      }
      output.hideVimModeIndicator = input.hideVimModeIndicator;
    }
  }
  return { action, scope, key, value: output };
}

export function planStatuslineMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: StatuslineMutationOperation,
) {
  return planSettingsPathOperation(userDir, projectDir, {
    scope: operation.scope,
    path: [operation.key],
    value: operation.value,
    remove: operation.action === "remove",
    summary: operation.action === "remove"
      ? `Use the inherited ${operation.key} at ${scopeLabel(operation.scope)} scope`
      : `Configure ${operation.key} at ${scopeLabel(operation.scope)} scope`,
  });
}

export function applyStatuslineMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: StatuslineMutationOperation,
  fingerprint: string,
) {
  const plan = planStatuslineMutation(userDir, projectDir, operation);
  return applySettingsPathOperation(userDir, projectDir, plan.operation, fingerprint);
}

function optionalInteger(value: unknown, minimum: number) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum) {
    throw new Error(`Value must be an integer of at least ${minimum}.`);
  }
  return value;
}
function number(value: unknown) { return typeof value === "number" ? value : undefined; }
function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
function statuslineKey(value: unknown): StatuslineKey | undefined {
  return value === "statusLine" || value === "subagentStatusLine" ? value : undefined;
}
function editableScope(value: unknown): EditableSettingsScope | undefined {
  return value === "user" || value === "project" || value === "local" ? value : undefined;
}
function scopeFor(source: ProvenanceSource): EditableSettingsScope | undefined {
  return source === "userSettings" ? "user"
    : source === "projectSettings" ? "project"
      : source === "localSettings" ? "local"
        : undefined;
}
function sourceLabel(source: ProvenanceSource) {
  return source === "userSettings" ? "Global"
    : source === "projectSettings" ? "Project"
      : source === "localSettings" ? "Local"
        : source;
}
function scopeLabel(scope: EditableSettingsScope) {
  return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local";
}

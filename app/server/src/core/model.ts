import {
  computeEffectiveKey,
  type ProvenanceSource,
  type SourcedSettings,
} from "./effective-config";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
  settingsPathFor,
  type EditableSettingsScope,
} from "./settings-operations";

export const MODEL_KEYS = [
  "model", "fallbackModel", "advisorModel", "effortLevel", "alwaysThinkingEnabled",
  "fastMode", "availableModels", "modelOverrides",
] as const;
export type ModelKey = typeof MODEL_KEYS[number];

export interface ModelSourceValue {
  source: ProvenanceSource;
  sourceLabel: string;
  scope?: EditableSettingsScope;
  path?: string;
  value: unknown;
  winner: boolean;
}

export interface ModelSettingItem {
  key: ModelKey;
  value: unknown;
  winningSource?: ProvenanceSource;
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

export function listModelSettings(input: {
  userDir: string;
  projectDir?: string;
  settingsSources: SourcedSettings[];
}): ModelInventory {
  const settings = MODEL_KEYS.map((key) => {
    const effective = computeEffectiveKey(input.settingsSources, key);
    const sources = input.settingsSources
      .filter((source) => source.value[key] !== undefined)
      .map((source) => {
        const scope = scopeForProvenance(source.source);
        return {
          source: source.source,
          sourceLabel: sourceLabel(source.source),
          scope,
          path: scope ? settingsPathFor(input.userDir, input.projectDir, scope) : undefined,
          value: source.value[key],
          winner: source.source === effective.winningSource,
        } satisfies ModelSourceValue;
      });
    return {
      key,
      value: effective.value,
      winningSource: effective.winningSource,
      sources,
      timing: timingFor(key),
      note: noteFor(key),
      editable: true,
    } satisfies ModelSettingItem;
  });
  const issues: string[] = [];
  const model = settings.find((item) => item.key === "model")?.value;
  if (typeof model === "string" && !validModel(model, settings.find((item) => item.key === "modelOverrides")?.value)) {
    issues.push(`Configured model '${model}' is not a recognized alias or Claude model id.`);
  }
  const effort = settings.find((item) => item.key === "effortLevel")?.value;
  if (effort !== undefined && !["low", "medium", "high", "xhigh"].includes(String(effort))) {
    issues.push(`Configured effort '${String(effort)}' cannot persist in settings.`);
  }
  return {
    settings,
    effectiveModelKnown: false,
    runningModelNote: "Session /model state, restored transcripts, organization defaults, and provider restrictions are not available from settings files.",
    issues,
  };
}

export function parseModelMutationOperation(value: unknown): ModelMutationOperation {
  const raw = record(value);
  const action = raw?.action;
  const scope = editableScope(raw?.scope);
  const key = modelKey(raw?.key);
  if ((action !== "set" && action !== "remove") || !scope || !key) {
    throw new Error("Model action, setting, and editable scope are required.");
  }
  if (action === "remove") return { action, scope, key };
  return { action, scope, key, value: validateModelValue(key, raw?.value, raw!) };
}

export function planModelMutation(
  userDir: string,
  projectDir: string | undefined,
  settingsSources: SourcedSettings[],
  operation: ModelMutationOperation,
) {
  if (operation.action === "set" && operation.key === "model") {
    const overrides = computeEffectiveKey(settingsSources, "modelOverrides").value;
    if (!validModel(operation.value, overrides)) {
      throw new Error("Use a known alias, a claude-* model id, or a configured modelOverrides key.");
    }
  }
  return planSettingsPathOperation(userDir, projectDir, {
    scope: operation.scope,
    path: [operation.key],
    value: operation.value,
    remove: operation.action === "remove",
    summary: operation.action === "remove"
      ? `Use the inherited ${operation.key} value at ${scopeLabel(operation.scope)} scope`
      : `Set ${operation.key} at ${scopeLabel(operation.scope)} scope`,
  });
}

export function applyModelMutation(
  userDir: string,
  projectDir: string | undefined,
  settingsSources: SourcedSettings[],
  operation: ModelMutationOperation,
  fingerprint: string,
) {
  const plan = planModelMutation(userDir, projectDir, settingsSources, operation);
  return applySettingsPathOperation(userDir, projectDir, plan.operation, fingerprint);
}

function validateModelValue(key: ModelKey, value: unknown, raw: Record<string, unknown>) {
  if (key === "model" || key === "advisorModel") {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${key} requires a model alias or id.`);
    return value.trim();
  }
  if (key === "effortLevel") {
    if (typeof value !== "string" || !["low", "medium", "high", "xhigh"].includes(value)) {
      throw new Error("Persisted effort must be low, medium, high, or xhigh.");
    }
    return value;
  }
  if (key === "alwaysThinkingEnabled" || key === "fastMode") {
    if (typeof value !== "boolean") throw new Error(`${key} must be on or off.`);
    return value;
  }
  if (key === "fallbackModel" || key === "availableModels") {
    if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string" && entry.trim())) {
      throw new Error(`${key} must be a list of model aliases or ids.`);
    }
    return value.map((entry) => (entry as string).trim()).filter((entry, index, all) => all.indexOf(entry) === index);
  }
  if (key === "modelOverrides") {
    const overrides = record(value);
    if (!overrides || !Object.entries(overrides).every(([from, to]) => from.trim() && typeof to === "string" && to.trim())) {
      throw new Error("modelOverrides must map model ids to provider ids.");
    }
    return overrides;
  }
  throw new Error(`Unsupported model setting ${String(raw.key)}.`);
}

function validModel(value: unknown, overrides: unknown) {
  if (typeof value !== "string") return false;
  if (["default", "best", "opus", "sonnet", "haiku", "fable", "opusplan", "opus[1m]", "sonnet[1m]", "opusplan[1m]"].includes(value)) return true;
  if (value.startsWith("claude-")) return true;
  return Boolean(record(overrides)?.[value]);
}
function timingFor(key: ModelKey): ModelSettingItem["timing"] {
  if (key === "effortLevel" || key === "alwaysThinkingEnabled" || key === "fastMode") return "live";
  if (key === "model") return "model-command";
  return "new-session";
}
function noteFor(key: ModelKey) {
  if (key === "model") return "Applies to new sessions. Run /model to switch the current session.";
  if (key === "effortLevel" || key === "alwaysThinkingEnabled" || key === "fastMode") return "Applies live.";
  if (key === "fallbackModel") return "The highest-precedence source replaces the whole fallback chain.";
  if (key === "availableModels") return "Restricts named selections; managed policy may replace lower lists.";
  if (key === "modelOverrides") return "Provider remaps merge per model id.";
  return "Applies to new sessions.";
}
function scopeForProvenance(source: ProvenanceSource): EditableSettingsScope | undefined {
  return source === "userSettings" ? "user" : source === "projectSettings" ? "project" : source === "localSettings" ? "local" : undefined;
}
function sourceLabel(source: ProvenanceSource) {
  return source === "userSettings" ? "Global" : source === "projectSettings" ? "Project" : source === "localSettings" ? "Local" : source;
}
function scopeLabel(scope: EditableSettingsScope) { return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local"; }
function editableScope(value: unknown): EditableSettingsScope | undefined { return value === "user" || value === "project" || value === "local" ? value : undefined; }
function modelKey(value: unknown): ModelKey | undefined { return typeof value === "string" && (MODEL_KEYS as readonly string[]).includes(value) ? value as ModelKey : undefined; }
function record(value: unknown): Record<string, unknown> | undefined { return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined; }

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  computeEffectiveKey,
  computeEffectivePermissionsAllow,
  type PermissionMode,
  type ProvenanceSource,
  type SourcedSettings,
} from "./effective-config";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
  settingsPathFor,
  type EditableSettingsScope,
} from "./settings-operations";

export type PermissionBucket = "allow" | "ask" | "deny";

export interface PermissionRuleItem {
  id: string;
  bucket: PermissionBucket;
  rule: string;
  source: ProvenanceSource;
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
  modeSource?: ProvenanceSource;
  trusted?: boolean;
  additionalDirectories: string[];
  issues: string[];
}

export type PermissionMutationOperation =
  | {
      action: "create";
      scope: EditableSettingsScope;
      bucket: PermissionBucket;
      rule: string;
    }
  | {
      action: "update";
      scope: EditableSettingsScope;
      bucket: PermissionBucket;
      index: number;
      rule: string;
    }
  | {
      action: "delete";
      scope: EditableSettingsScope;
      bucket: PermissionBucket;
      index: number;
    }
  | {
      action: "set-mode";
      scope: EditableSettingsScope;
      mode?: PermissionMode;
    };

export function listPermissions(input: {
  userDir: string;
  projectDir?: string;
  settingsSources: SourcedSettings[];
}): PermissionsInventory {
  const modeValue = computeEffectiveKey(input.settingsSources, "permissions.defaultMode");
  const mode = permissionMode(modeValue.value) ?? "default";
  const effectiveAllow = computeEffectivePermissionsAllow(input.settingsSources, mode);
  const dropped = new Set(effectiveAllow.droppedByMode);
  const trusted = input.projectDir ? readTrust(input.userDir, input.projectDir) : undefined;
  const rules: PermissionRuleItem[] = [];

  for (const source of input.settingsSources) {
    const permissions = record(source.value.permissions);
    if (!permissions) continue;
    const scope = scopeForProvenance(source.source);
    for (const bucket of ["deny", "ask", "allow"] as const) {
      const declared = stringArray(permissions[bucket]);
      declared.forEach((rule, index) => {
        const projectAllowInert = bucket === "allow"
          && (source.source === "projectSettings" || source.source === "localSettings")
          && trusted === false;
        const droppedByMode = bucket === "allow" && dropped.has(rule);
        const inactiveReason = projectAllowInert
          ? "Workspace trust has not been accepted; project allow rules are inert."
          : droppedByMode
            ? "Auto mode drops this broad allow rule."
            : undefined;
        rules.push({
          id: `${source.source}:${bucket}:${index}:${rule}`,
          bucket,
          rule,
          source: source.source,
          sourceLabel: sourceLabel(source.source),
          path: scope ? settingsPathFor(input.userDir, input.projectDir, scope) : undefined,
          index,
          editable: scope !== undefined,
          active: inactiveReason === undefined,
          inactiveReason,
          issues: ruleIssues(rule, bucket),
          operationTarget: scope ? { scope, index } : undefined,
        });
      });
    }
  }

  const additionalDirectories = computeEffectiveKey(
    input.settingsSources,
    "permissions.additionalDirectories",
  ).value;
  const issues: string[] = [];
  if (trusted === false) issues.push("This workspace is untrusted; project allow rules and additional directories are not active.");
  if (mode === "auto" && dropped.size > 0) issues.push(`${dropped.size} broad allow rule${dropped.size === 1 ? " is" : "s are"} inactive in auto mode.`);
  return {
    rules,
    mode,
    modeSource: modeValue.winningSource,
    trusted,
    additionalDirectories: Array.isArray(additionalDirectories)
      ? additionalDirectories.filter((value): value is string => typeof value === "string")
      : [],
    issues,
  };
}

export function parsePermissionMutationOperation(value: unknown): PermissionMutationOperation {
  const raw = record(value);
  const action = string(raw?.action);
  const scope = editableScope(raw?.scope);
  if (!action || !scope) throw new Error("Permission action and editable scope are required.");
  if (action === "set-mode") {
    if (raw?.mode === undefined || raw.mode === null || raw.mode === "") {
      return { action, scope };
    }
    const mode = permissionMode(raw.mode);
    if (!mode) throw new Error("Choose a supported permission mode.");
    if (mode === "auto" && scope !== "user") {
      throw new Error("Auto mode can only be requested from Global scope.");
    }
    return { action, scope, mode };
  }
  const bucket = permissionBucket(raw?.bucket);
  if (!bucket) throw new Error("Choose Allow, Ask, or Deny.");
  if (action === "create") return { action, scope, bucket, rule: validateRule(raw?.rule) };
  const index = validIndex(raw?.index);
  if (index === undefined) throw new Error("The selected permission rule is invalid.");
  if (action === "update") return { action, scope, bucket, index, rule: validateRule(raw?.rule) };
  if (action === "delete") return { action, scope, bucket, index };
  throw new Error("Unsupported permission action.");
}

export function planPermissionMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: PermissionMutationOperation,
) {
  if (operation.action === "set-mode") {
    return planSettingsPathOperation(userDir, projectDir, {
      scope: operation.scope,
      path: ["permissions", "defaultMode"],
      value: operation.mode,
      remove: operation.mode === undefined,
      summary: operation.mode
        ? `Set ${scopeLabel(operation.scope)} permission mode to ${operation.mode}`
        : `Use the inherited permission mode at ${scopeLabel(operation.scope)} scope`,
    });
  }
  const settings = readScopeSettings(userDir, projectDir, operation.scope);
  const rules = stringArray(record(settings.permissions)?.[operation.bucket]);
  let path: (string | number)[];
  let value: unknown;
  let remove = false;
  if (operation.action === "create") {
    if (rules.includes(operation.rule)) throw new Error("That exact rule already exists in this scope.");
    path = ["permissions", operation.bucket, rules.length];
    value = operation.rule;
  } else {
    if (operation.index >= rules.length) throw new Error("That rule changed or no longer exists.");
    path = ["permissions", operation.bucket, operation.index];
    if (operation.action === "delete") {
      remove = true;
      value = undefined;
    } else {
      value = operation.rule;
    }
  }
  return planSettingsPathOperation(userDir, projectDir, {
    scope: operation.scope,
    path,
    value,
    remove,
    summary: `${capitalize(operation.action)} ${operation.bucket} rule at ${scopeLabel(operation.scope)} scope`,
  });
}

export function applyPermissionMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: PermissionMutationOperation,
  fingerprint: string,
) {
  const plan = planPermissionMutation(userDir, projectDir, operation);
  return applySettingsPathOperation(userDir, projectDir, plan.operation, fingerprint);
}

function ruleIssues(rule: string, bucket: PermissionBucket) {
  const issues: string[] = [];
  if (/^(Write|NotebookEdit|Glob)\(/.test(rule)) {
    issues.push("Claude accepts this rule but never matches it. Use Edit(...) for file writes.");
  }
  if (bucket === "allow" && /^Edit\((?:\.claude|\.git|\.mcp\.json)/.test(rule)) {
    issues.push("Protected-path checks run before allow rules, so this rule cannot grant that write.");
  }
  if (bucket === "allow" && /^Bash\(rm(?:\s|:)\*/.test(rule)) {
    issues.push("This broadly allows destructive removal commands.");
  }
  if (!/^[A-Za-z*][A-Za-z0-9_*]*(?:\(.*\))?$/.test(rule)) {
    issues.push("The rule shape is unusual; preserve it byte-for-byte and verify in Claude Code.");
  }
  return issues;
}

function readTrust(userDir: string, projectDir: string): boolean | undefined {
  const candidates = [join(dirname(userDir), ".claude.json"), join(userDir, ".claude.json")];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      const root = record(JSON.parse(readFileSync(path, "utf8")));
      const state = record(record(root?.projects)?.[projectDir]);
      if (typeof state?.hasTrustDialogAccepted === "boolean") return state.hasTrustDialogAccepted;
    } catch {
      // Keep trust unknown when the read-only state file is malformed.
    }
  }
  return undefined;
}

function readScopeSettings(userDir: string, projectDir: string | undefined, scope: EditableSettingsScope) {
  const path = settingsPathFor(userDir, projectDir, scope);
  if (!existsSync(path)) return {};
  try {
    return record(JSON.parse(readFileSync(path, "utf8"))) ?? {};
  } catch {
    return {};
  }
}

function validateRule(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Permission rule text is required.");
  if (value.includes("\n") || value.includes("\r")) throw new Error("Permission rules must fit on one line.");
  return value;
}

function permissionMode(value: unknown): PermissionMode | undefined {
  return typeof value === "string" && ["default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions"].includes(value)
    ? value as PermissionMode
    : value === "manual"
      ? "default"
      : undefined;
}

function permissionBucket(value: unknown): PermissionBucket | undefined {
  return value === "allow" || value === "ask" || value === "deny" ? value : undefined;
}

function scopeForProvenance(source: ProvenanceSource): EditableSettingsScope | undefined {
  return source === "userSettings" ? "user" : source === "projectSettings" ? "project" : source === "localSettings" ? "local" : undefined;
}

function sourceLabel(source: ProvenanceSource) {
  return source === "userSettings" ? "Global" : source === "projectSettings" ? "Project" : source === "localSettings" ? "Local" : source;
}

function scopeLabel(scope: EditableSettingsScope) {
  return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local";
}

function editableScope(value: unknown): EditableSettingsScope | undefined {
  return value === "user" || value === "project" || value === "local" ? value : undefined;
}

function validIndex(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

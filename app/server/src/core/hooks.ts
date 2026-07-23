import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { InstalledPluginEntry } from "./skills";
import type { ProvenanceSource, SourcedSettings } from "./effective-config";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
  settingsPathFor,
  type EditableSettingsScope,
  type SettingsPathOperation,
} from "./settings-operations";

export const HOOK_EVENTS = [
  "SessionStart", "SessionEnd", "Setup", "UserPromptSubmit", "UserPromptExpansion",
  "Stop", "StopFailure", "MessageDisplay", "Notification", "PreToolUse", "PostToolUse",
  "PostToolUseFailure", "PostToolBatch", "PermissionRequest", "PermissionDenied",
  "SubagentStart", "SubagentStop", "TaskCreated", "TaskCompleted", "TeammateIdle",
  "InstructionsLoaded", "ConfigChange", "PreCompact", "PostCompact", "CwdChanged",
  "FileChanged", "WorktreeCreate", "WorktreeRemove", "Elicitation", "ElicitationResult",
] as const;

export type HookEvent = typeof HOOK_EVENTS[number];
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
  event: HookEvent;
  matcher?: string;
  handler: HookHandlerView;
  source: {
    kind: "settings" | "plugin";
    label: string;
    provenance?: ProvenanceSource;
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
  disableAllSource?: ProvenanceSource;
  issues: string[];
}

export type HookMutationOperation =
  | {
      action: "create";
      scope: EditableSettingsScope;
      event: HookEvent;
      matcher?: string;
      handler: Record<string, unknown>;
    }
  | {
      action: "update";
      scope: EditableSettingsScope;
      event: HookEvent;
      groupIndex: number;
      handlerIndex: number;
      handler: Record<string, unknown>;
    }
  | {
      action: "delete";
      scope: EditableSettingsScope;
      event: HookEvent;
      groupIndex: number;
      handlerIndex: number;
    }
  | {
      action: "set-all-enabled";
      scope: EditableSettingsScope;
      enabled: boolean;
    };

export function listHooks(input: {
  userDir: string;
  projectDir?: string;
  view?: string;
  settingsSources: SourcedSettings[];
  installedPlugins: InstalledPluginEntry[];
}): HooksInventory {
  const hooks: HookListItem[] = [];
  const issues: string[] = [];
  const settingsSources = input.settingsSources.filter((source) =>
    input.view === "project"
      ? source.source === "projectSettings" || source.source === "localSettings"
      : source.source === "userSettings"
  );

  for (const source of settingsSources) {
    const scope = scopeForProvenance(source.source);
    if (!scope) continue;
    const filePath = settingsPathFor(input.userDir, input.projectDir, scope);
    collectHookObject({
      root: record(source.value.hooks),
      source: {
        kind: "settings",
        label: sourceLabel(source.source),
        provenance: source.source,
        path: filePath,
      },
      editable: true,
      effect: "live",
      scope,
      items: hooks,
      issues,
    });
  }

  for (const plugin of input.installedPlugins) {
    const manifest = readObject(join(plugin.installPath, ".claude-plugin", "plugin.json"));
    const hookSources = pluginHookSources(plugin.installPath, manifest?.hooks);
    for (const source of hookSources) {
      collectHookObject({
        root: source.value,
        source: {
          kind: "plugin",
          label: plugin.pluginId,
          pluginId: plugin.pluginId,
          path: source.path,
        },
        editable: false,
        effect: "reload-plugins",
        items: hooks,
        issues,
      });
    }
  }

  let disableAllHooks = false;
  let disableAllSource: ProvenanceSource | undefined;
  for (const source of input.settingsSources) {
    if (source.value.disableAllHooks === true) {
      disableAllHooks = true;
      disableAllSource ??= source.source;
    }
  }
  return {
    hooks: hooks.sort((a, b) =>
      a.event.localeCompare(b.event) || a.source.label.localeCompare(b.source.label)
    ),
    disableAllHooks,
    disableAllSource,
    issues,
  };
}

export function parseHookMutationOperation(value: unknown): HookMutationOperation {
  const raw = record(value);
  const action = string(raw?.action);
  const scope = editableScope(raw?.scope);
  if (!action || !scope) throw new Error("Hook action and editable scope are required.");
  if (action === "set-all-enabled") {
    if (typeof raw?.enabled !== "boolean") throw new Error("Hook enablement state is required.");
    return { action, scope, enabled: raw.enabled };
  }
  const event = hookEvent(raw?.event);
  if (!event) throw new Error("Choose a supported hook event.");
  if (action === "create") {
    return {
      action,
      scope,
      event,
      matcher: optionalString(raw?.matcher),
      handler: validateHandler(raw?.handler),
    };
  }
  const groupIndex = index(raw?.groupIndex);
  const handlerIndex = index(raw?.handlerIndex);
  if (groupIndex === undefined || handlerIndex === undefined) {
    throw new Error("The selected hook location is invalid.");
  }
  if (action === "update") {
    return {
      action,
      scope,
      event,
      groupIndex,
      handlerIndex,
      handler: validateHandler(raw?.handler),
    };
  }
  if (action === "delete") return { action, scope, event, groupIndex, handlerIndex };
  throw new Error("Unsupported hook action.");
}

export function planHookMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: HookMutationOperation,
) {
  if (operation.action === "set-all-enabled") {
    return planSettingsPathOperation(userDir, projectDir, {
      scope: operation.scope,
      path: ["disableAllHooks"],
      value: operation.enabled ? undefined : true,
      remove: operation.enabled,
      summary: `${operation.enabled ? "Enable" : "Disable"} settings-file hooks at ${scopeLabel(operation.scope)} scope`,
    });
  }
  const settings = readScopeSettings(userDir, projectDir, operation.scope);
  const groups = hookGroups(settings, operation.event);
  let path: (string | number)[];
  let value: unknown;
  let remove = false;
  if (operation.action === "create") {
    const groupIndex = groups.findIndex((group) =>
      optionalString(group.matcher) === operation.matcher
    );
    if (groupIndex >= 0) {
      const handlers = Array.isArray(groups[groupIndex]?.hooks) ? groups[groupIndex]!.hooks : [];
      path = ["hooks", operation.event, groupIndex, "hooks", handlers.length];
      value = operation.handler;
    } else {
      path = ["hooks", operation.event, groups.length];
      value = {
        ...(operation.matcher ? { matcher: operation.matcher } : {}),
        hooks: [operation.handler],
      };
    }
  } else {
    assertHookTarget(groups, operation.groupIndex, operation.handlerIndex);
    path = ["hooks", operation.event, operation.groupIndex, "hooks", operation.handlerIndex];
    if (operation.action === "delete") {
      remove = true;
      value = undefined;
    } else {
      const handlers = groups[operation.groupIndex]?.hooks;
      const existing = Array.isArray(handlers)
        ? record(handlers[operation.handlerIndex]) ?? {}
        : {};
      value = mergeHandler(existing, operation.handler);
    }
  }
  return planSettingsPathOperation(userDir, projectDir, {
    scope: operation.scope,
    path,
    value,
    remove,
    summary: `${capitalize(operation.action)} ${operation.event} hook at ${scopeLabel(operation.scope)} scope`,
  });
}

export function applyHookMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: HookMutationOperation,
  fingerprint: string,
) {
  const plan = planHookMutation(userDir, projectDir, operation);
  const pathOperation = plan.operation as SettingsPathOperation;
  return applySettingsPathOperation(userDir, projectDir, pathOperation, fingerprint);
}

function collectHookObject(input: {
  root?: Record<string, unknown>;
  source: HookListItem["source"];
  editable: boolean;
  effect: HookListItem["effect"];
  scope?: EditableSettingsScope;
  items: HookListItem[];
  issues: string[];
}) {
  if (!input.root) return;
  const hookRoot = record(input.root.hooks) ?? input.root;
  for (const [eventName, rawGroups] of Object.entries(hookRoot)) {
    const event = hookEvent(eventName);
    if (!event) {
      if (eventName !== "description") input.issues.push(`${input.source.label}: unknown hook event '${eventName}'.`);
      continue;
    }
    if (!Array.isArray(rawGroups)) {
      input.issues.push(`${input.source.label}: ${event} must be an array.`);
      continue;
    }
    rawGroups.forEach((rawGroup, groupIndex) => {
      const group = record(rawGroup);
      if (!group || !Array.isArray(group.hooks)) {
        input.issues.push(`${input.source.label}: ${event} group ${groupIndex + 1} has no handlers.`);
        return;
      }
      const matcher = optionalString(group.matcher);
      group.hooks.forEach((rawHandler, handlerIndex) => {
        const handler = record(rawHandler);
        const type = handlerType(handler?.type);
        if (!handler || !type) {
          input.issues.push(`${input.source.label}: ${event} handler ${handlerIndex + 1} has an unsupported type.`);
          return;
        }
        input.items.push({
          id: createHash("sha256")
            .update(`${input.source.path ?? input.source.label}\0${event}\0${groupIndex}\0${handlerIndex}`)
            .digest("hex"),
          event,
          matcher,
          handler: sanitizeHandler(handler, type),
          source: input.source,
          editable: input.editable,
          effect: input.effect,
          operationTarget: input.scope === undefined
            ? undefined
            : { scope: input.scope, groupIndex, handlerIndex },
          issues: hookIssues(event, matcher, handler, type),
        });
      });
    });
  }
}

function pluginHookSources(root: string, raw: unknown): Array<{ path?: string; value: Record<string, unknown> }> {
  if (record(raw)) return [{ value: record(raw)! }];
  const declarations = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : ["./hooks/hooks.json"];
  const sources: Array<{ path?: string; value: Record<string, unknown> }> = [];
  for (const declaration of declarations) {
    if (typeof declaration !== "string") continue;
    const path = safePluginPath(root, declaration);
    const value = path ? readObject(path) : undefined;
    if (path && value) sources.push({ path, value });
  }
  return sources;
}

function safePluginPath(root: string, declaration: string) {
  const path = resolve(root, declaration);
  const relative = path.slice(resolve(root).length);
  return relative === "" || (relative.startsWith("/") && !relative.includes("/../")) ? path : undefined;
}

function readObject(path: string) {
  if (!existsSync(path)) return undefined;
  try {
    return record(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return undefined;
  }
}

function readScopeSettings(userDir: string, projectDir: string | undefined, scope: EditableSettingsScope) {
  const path = settingsPathFor(userDir, projectDir, scope);
  return readObject(path) ?? {};
}

function hookGroups(settings: Record<string, unknown>, event: HookEvent) {
  const groups = record(settings.hooks)?.[event];
  return Array.isArray(groups) ? groups.map((group) => record(group) ?? {}) : [];
}

function assertHookTarget(groups: Record<string, unknown>[], groupIndex: number, handlerIndex: number) {
  const handlers = groups[groupIndex]?.hooks;
  if (!Array.isArray(handlers) || !record(handlers[handlerIndex])) {
    throw new Error("That hook changed or no longer exists. Reload and try again.");
  }
}

function validateHandler(value: unknown): Record<string, unknown> {
  const handler = record(value);
  const type = handlerType(handler?.type);
  if (!handler || !type) throw new Error("Choose a supported hook handler type.");
  const required = type === "command"
    ? "command"
    : type === "http"
      ? "url"
      : type === "mcp_tool"
        ? "server"
        : "prompt";
  if (!string(handler[required])) throw new Error(`${capitalize(type)} hooks require ${required}.`);
  if (type === "mcp_tool" && !string(handler.tool)) throw new Error("MCP tool hooks require a tool name.");
  if (handler.timeout !== undefined && (typeof handler.timeout !== "number" || handler.timeout <= 0)) {
    throw new Error("Hook timeout must be greater than zero.");
  }
  return { ...handler, type };
}

function mergeHandler(existing: Record<string, unknown>, next: Record<string, unknown>) {
  const existingType = handlerType(existing.type);
  const nextType = handlerType(next.type);
  if (existingType === nextType) {
    const preserved = existingType === "http" && record(existing.headers)
      ? { headers: existing.headers }
      : {};
    return { ...existing, ...preserved, ...next };
  }
  return next;
}

function sanitizeHandler(handler: Record<string, unknown>, type: HookHandlerType): HookHandlerView {
  return {
    type,
    command: optionalString(handler.command),
    prompt: optionalString(handler.prompt),
    url: optionalString(handler.url),
    server: optionalString(handler.server),
    tool: optionalString(handler.tool),
    timeout: typeof handler.timeout === "number" ? handler.timeout : undefined,
    if: optionalString(handler.if),
    statusMessage: optionalString(handler.statusMessage),
    async: typeof handler.async === "boolean" ? handler.async : undefined,
    headerNames: record(handler.headers) ? Object.keys(record(handler.headers)!) : undefined,
    allowedEnvVars: stringArray(handler.allowedEnvVars),
    hasHiddenFields: Object.keys(handler).some((key) =>
      !["type", "command", "prompt", "url", "server", "tool", "timeout", "if", "statusMessage", "async", "allowedEnvVars"].includes(key)
    ),
  };
}

function hookIssues(
  event: HookEvent,
  matcher: string | undefined,
  handler: Record<string, unknown>,
  type: HookHandlerType,
) {
  const issues: string[] = [];
  if (handler.if !== undefined && !["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "PermissionDenied"].includes(event)) {
    issues.push("The if filter is ignored on this event, so this handler never runs.");
  }
  if (type === "http" && (event === "SessionStart" || event === "Setup")) {
    issues.push("HTTP handlers are not loaded for this event.");
  }
  if (matcher && regexLike(matcher)) {
    try {
      new RegExp(matcher);
    } catch {
      issues.push("Invalid matcher regex; Claude silently skips this hook.");
    }
  }
  if (type === "command" && optionalString(handler.command)?.startsWith("./")) {
    issues.push("Relative hook commands resolve from the session directory and can be fragile.");
  }
  return issues;
}

function regexLike(value: string) {
  return /[^A-Za-z0-9_\-\s,|]/.test(value);
}

function sourceLabel(source: ProvenanceSource) {
  return source === "userSettings" ? "Global" : source === "projectSettings" ? "Project" : source === "localSettings" ? "Local" : source;
}

function scopeForProvenance(source: ProvenanceSource): EditableSettingsScope | undefined {
  return source === "userSettings" ? "user" : source === "projectSettings" ? "project" : source === "localSettings" ? "local" : undefined;
}

function scopeLabel(scope: EditableSettingsScope) {
  return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local";
}

function hookEvent(value: unknown): HookEvent | undefined {
  return typeof value === "string" && (HOOK_EVENTS as readonly string[]).includes(value)
    ? value as HookEvent
    : undefined;
}

function handlerType(value: unknown): HookHandlerType | undefined {
  return typeof value === "string" && ["command", "prompt", "agent", "http", "mcp_tool"].includes(value)
    ? value as HookHandlerType
    : undefined;
}

function editableScope(value: unknown): EditableSettingsScope | undefined {
  return value === "user" || value === "project" || value === "local" ? value : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionalString(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function stringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : undefined;
}

function index(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

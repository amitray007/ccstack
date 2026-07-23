import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Diff } from "./diff";
import { applyDiff, computeFileDiff, type ApplyResult } from "./dry-run";
import { deleteJSONPath, setJSONPath } from "./jsonc-edit";

export type EditableSettingsScope = "user" | "project" | "local";

export interface SettingsPathOperation {
  scope: EditableSettingsScope;
  path: (string | number)[];
  value?: unknown;
  remove?: boolean;
  summary: string;
}

export interface SettingsPathPlan {
  operation: SettingsPathOperation;
  filePath: string;
  diff: Diff;
  fingerprint: string;
}

const PUBLIC_HOOK_HANDLER_KEYS = new Set([
  "type",
  "command",
  "prompt",
  "url",
  "server",
  "tool",
  "timeout",
  "if",
  "statusMessage",
  "async",
  "allowedEnvVars",
  // statusLine is also `{ type: "command", ... }`, but these are display controls rather than
  // hidden hook-handler fields. Keeping them visible makes the reviewed diff truthful.
  "padding",
  "refreshInterval",
  "hideVimModeIndicator",
]);

/**
 * Settings files can contain credential-bearing hook fields unrelated to the mutation being
 * reviewed. Applying a reviewed operation only needs the domain operation + server fingerprint,
 * so browser previews receive a structurally faithful but value-redacted copy.
 */
export function sanitizeSettingsPlanForClient<
  Plan extends { filePath: string; diff: Diff },
>(plan: Plan): Plan {
  if (!/\/settings(?:\.local)?\.json$/.test(plan.filePath)) return plan;
  return {
    ...plan,
    diff: {
      ...plan.diff,
      files: plan.diff.files.map((file) => ({
        ...file,
        before: sanitizeSettingsText(file.before),
        after: sanitizeSettingsText(file.after),
      })),
    },
  };
}

export function settingsPathFor(
  userDir: string,
  projectDir: string | undefined,
  scope: EditableSettingsScope,
): string {
  if (scope === "user") return join(userDir, "settings.json");
  if (!projectDir) throw new Error(`${scope} settings require a selected project.`);
  return join(
    projectDir,
    ".claude",
    scope === "project" ? "settings.json" : "settings.local.json",
  );
}

export function planSettingsPathOperation(
  userDir: string,
  projectDir: string | undefined,
  operation: SettingsPathOperation,
): SettingsPathPlan {
  if (operation.path.length === 0 || operation.path.some((part) =>
    typeof part === "string" ? part.length === 0 : !Number.isInteger(part) || part < 0
  )) {
    throw new Error("A valid settings path is required.");
  }
  if (operation.remove && operation.value !== undefined) {
    throw new Error("A settings operation cannot set and remove a value at the same time.");
  }
  if (!operation.remove && operation.value === undefined) {
    throw new Error("A settings value is required.");
  }

  const filePath = settingsPathFor(userDir, projectDir, operation.scope);
  const before = existsSync(filePath) ? readFileSync(filePath, "utf8") : "";
  const after = operation.remove
    ? deleteJSONPath(before, operation.path)
    : setJSONPath(before, operation.path, operation.value);
  const diff = computeFileDiff({
    path: filePath,
    after,
    summary: operation.summary,
  });
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ operation, diff }))
    .digest("hex");
  return { operation, filePath, diff, fingerprint };
}

export function applySettingsPathOperation(
  userDir: string,
  projectDir: string | undefined,
  operation: SettingsPathOperation,
  fingerprint: string,
): ApplyResult {
  const plan = planSettingsPathOperation(userDir, projectDir, operation);
  if (plan.fingerprint !== fingerprint) {
    return {
      status: "conflict",
      conflictingFiles: plan.diff.files.map((file) => ({
        path: file.path,
        expectedBefore: file.before,
        actualCurrent: file.before,
      })),
    };
  }
  return applyDiff(plan.diff);
}

function sanitizeSettingsText(text: string | undefined) {
  if (text === undefined) return undefined;
  try {
    const value = JSON.parse(text) as unknown;
    return `${JSON.stringify(redactSettingsValue(value), null, indentation(text))}\n`;
  } catch {
    return "Settings content is not valid JSON; hidden values are omitted from this preview.\n";
  }
}

function redactSettingsValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => redactSettingsValue(entry));
  if (!value || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  if (
    typeof source.type === "string"
    && ["command", "prompt", "agent", "http", "mcp_tool"].includes(source.type)
  ) {
    return Object.fromEntries(Object.entries(source).map(([handlerKey, handlerValue]) => {
      if (handlerKey === "headers") return [handlerKey, redactValueMap(handlerValue)];
      if (PUBLIC_HOOK_HANDLER_KEYS.has(handlerKey)) {
        return [handlerKey, redactSettingsValue(handlerValue)];
      }
      return [handlerKey, "<preserved by ccstack>"];
    }));
  }
  return Object.fromEntries(Object.entries(source).map(([childKey, childValue]) => {
    if (childKey === "headers" || childKey === "env") {
      return [childKey, redactValueMap(childValue)];
    }
    if (isSensitiveKey(childKey)) return [childKey, "<redacted>"];
    return [childKey, redactSettingsValue(childValue)];
  }));
}

function redactValueMap(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "<redacted>";
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>).map((name) => [name, "<redacted>"]),
  );
}

function isSensitiveKey(key: string) {
  return /(?:^|[_-])(authorization|cookie|credential|password|secret|token|api[_-]?key)(?:$|[_-])/i
    .test(key);
}

function indentation(text: string) {
  const match = text.match(/\n([ \t]+)"/);
  return match?.[1]?.includes("\t") ? "\t" : match?.[1]?.length ?? 2;
}

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Diff } from "./diff";
import { applyDiff, computeFileDiff, type ApplyResult } from "./dry-run";
import { deleteJSONPath, setJSONPath, tolerantParseJSON } from "./jsonc-edit";

export interface McpSettingsToggleOperation {
  name: string;
  registeredName: string;
  enabled: boolean;
}

export interface McpSettingsTogglePreview {
  fingerprint: string;
  summary: string;
  changes: string[];
  warnings: string[];
  effect: "new-session";
}

interface TogglePlan {
  diff: Diff;
  preview: McpSettingsTogglePreview;
}

type RawObject = Record<string, unknown>;

function isRecord(value: unknown): value is RawObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readCurrent(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

function parseSettings(text: string): RawObject {
  if (!text.trim()) return {};
  const parsed = tolerantParseJSON(text);
  if (parsed.errors.length > 0 || !isRecord(parsed.value)) {
    throw new Error("The target settings file is not valid JSON and cannot be edited safely.");
  }
  return parsed.value;
}

function isNamedDeny(value: unknown, names: Set<string>): boolean {
  return isRecord(value) && typeof value.serverName === "string" && names.has(value.serverName);
}

function fingerprint(operation: McpSettingsToggleOperation, diff: Diff): string {
  return createHash("sha256")
    .update(JSON.stringify([operation, diff.files.map((file) => [file.path, file.before, file.after])]))
    .digest("hex");
}

export function planMcpSettingsToggle(
  userDir: string,
  projectDir: string | undefined,
  operation: McpSettingsToggleOperation,
): TogglePlan {
  const path = projectDir
    ? join(projectDir, ".claude", "settings.local.json")
    : join(userDir, "settings.json");
  const before = readCurrent(path);
  const root = parseSettings(before);
  const current = Array.isArray(root.deniedMcpServers) ? root.deniedMcpServers : [];
  const names = new Set([operation.name, operation.registeredName]);
  const withoutThisServer = current.filter((entry) => !isNamedDeny(entry, names));
  const next = operation.enabled
    ? withoutThisServer
    : [...withoutThisServer, { serverName: operation.registeredName }];
  const after = next.length > 0
    ? setJSONPath(before, ["deniedMcpServers"], next)
    : deleteJSONPath(before, ["deniedMcpServers"]);
  const verb = operation.enabled ? "Enable" : "Disable";
  const scope = projectDir ? "this project" : "Global scope";
  const summary = `${verb} MCP server '${operation.name}' for ${scope}`;
  const diff = computeFileDiff({ path, after, summary });
  return {
    diff,
    preview: {
      fingerprint: fingerprint(operation, diff),
      summary,
      changes: [`${verb} server loading for ${scope}`],
      warnings: [],
      effect: "new-session",
    },
  };
}

export function applyMcpSettingsToggle(
  userDir: string,
  projectDir: string | undefined,
  operation: McpSettingsToggleOperation,
  expectedFingerprint: string,
): ApplyResult {
  const plan = planMcpSettingsToggle(userDir, projectDir, operation);
  if (plan.preview.fingerprint !== expectedFingerprint) {
    return {
      status: "conflict",
      conflictingFiles: plan.diff.files.map((file) => ({
        path: file.path,
        expectedBefore: undefined,
        actualCurrent: file.before,
      })),
    };
  }
  return applyDiff(plan.diff);
}

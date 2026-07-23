import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Diff } from "./diff";
import { applyDiff, computeFileDiff, type ApplyResult } from "./dry-run";
import { deleteJSONPath, setJSONPath, tolerantParseJSON } from "./jsonc-edit";
import type { McpTransport } from "./mcp";

export interface EditableMcpDefinition {
  type: Exclude<McpTransport, "connector" | "unknown">;
  command?: string;
  args?: string[];
  url?: string;
  timeout?: number | null;
  alwaysLoad?: boolean | null;
}

export type McpProjectOperation =
  | { action: "edit"; name: string; definition: EditableMcpDefinition }
  | { action: "create"; name: string; definition: EditableMcpDefinition }
  | { action: "delete"; name: string }
  | { action: "access"; name: string; state: "approved" | "rejected" | "pending" };

export interface McpOperationPreview {
  fingerprint: string;
  summary: string;
  changes: string[];
  warnings: string[];
  effect: "new-session";
}

interface OperationPlan {
  diff: Diff;
  preview: McpOperationPreview;
}

type RawObject = Record<string, unknown>;

function isRecord(value: unknown): value is RawObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseMcpProjectOperation(value: unknown): McpProjectOperation {
  if (!isRecord(value) || typeof value.action !== "string" || typeof value.name !== "string") {
    throw new Error("A valid MCP operation is required.");
  }
  if (value.action === "delete") return { action: "delete", name: value.name };
  if (value.action === "access") {
    if (value.state !== "approved" && value.state !== "rejected" && value.state !== "pending") {
      throw new Error("Access state must be approved, rejected, or pending.");
    }
    return { action: "access", name: value.name, state: value.state };
  }
  if (value.action !== "edit" && value.action !== "create") {
    throw new Error("Unsupported MCP operation.");
  }
  if (!isRecord(value.definition)) throw new Error("A server definition is required.");
  const definition = value.definition;
  const args = definition.args;
  if (args !== undefined && (!Array.isArray(args) || !args.every((entry) => typeof entry === "string"))) {
    throw new Error("Arguments must be strings.");
  }
  return {
    action: value.action,
    name: value.name,
    definition: {
      type: definition.type as EditableMcpDefinition["type"],
      command: typeof definition.command === "string" ? definition.command : undefined,
      args: args as string[] | undefined,
      url: typeof definition.url === "string" ? definition.url : undefined,
      timeout: definition.timeout === null || typeof definition.timeout === "number" ? definition.timeout : undefined,
      alwaysLoad: definition.alwaysLoad === null || typeof definition.alwaysLoad === "boolean" ? definition.alwaysLoad : undefined,
    },
  };
}

function readCurrent(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

function parsedObject(text: string, label: string): RawObject {
  if (!text.trim()) return {};
  const parsed = tolerantParseJSON(text);
  if (parsed.errors.length > 0 || !isRecord(parsed.value)) {
    throw new Error(`${label} is not valid JSON and cannot be edited safely.`);
  }
  return parsed.value;
}

export function validateMcpName(value: string): string {
  const name = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name)) {
    throw new Error("Server names must start with a letter or number and use only letters, numbers, dots, underscores, or hyphens.");
  }
  return name;
}

export function validateEditableMcpDefinition(input: EditableMcpDefinition): EditableMcpDefinition {
  if (!["stdio", "http", "sse", "ws"].includes(input.type)) {
    throw new Error("Unsupported MCP transport.");
  }
  if (input.type === "stdio" && !input.command?.trim()) {
    throw new Error("A stdio server requires a command.");
  }
  if (input.type !== "stdio" && !input.url?.trim()) {
    throw new Error("A remote server requires a URL.");
  }
  if (input.args !== undefined && !input.args.every((entry) => typeof entry === "string")) {
    throw new Error("Arguments must be strings.");
  }
  if (input.timeout !== undefined && input.timeout !== null
    && (!Number.isInteger(input.timeout) || input.timeout < 1000)) {
    throw new Error("Timeout must be an integer of at least 1000 milliseconds.");
  }
  return {
    type: input.type,
    command: input.command?.trim(),
    args: input.args?.map((entry) => entry.trim()).filter(Boolean),
    url: input.url?.trim(),
    timeout: input.timeout,
    alwaysLoad: input.alwaysLoad,
  };
}

function serverMap(root: RawObject): RawObject {
  return isRecord(root.mcpServers) ? root.mcpServers : {};
}

function setOrDelete(text: string, path: (string | number)[], value: unknown): string {
  return value === undefined || value === null ? deleteJSONPath(text, path) : setJSONPath(text, path, value);
}

function definitionObject(input: EditableMcpDefinition): RawObject {
  const out: RawObject = { type: input.type };
  if (input.type === "stdio") {
    out.command = input.command;
    if (input.args?.length) out.args = input.args;
  } else {
    out.url = input.url;
  }
  if (input.timeout !== undefined && input.timeout !== null) out.timeout = input.timeout;
  if (input.alwaysLoad !== undefined && input.alwaysLoad !== null) out.alwaysLoad = input.alwaysLoad;
  return out;
}

function editDefinition(text: string, name: string, input: EditableMcpDefinition): { after: string; changes: string[] } {
  const root = parsedObject(text, ".mcp.json");
  const current = serverMap(root)[name];
  if (!isRecord(current)) throw new Error(`MCP server '${name}' no longer exists.`);
  const currentType = current.type === undefined ? "stdio" : current.type;
  if (currentType !== input.type) {
    throw new Error("Changing transport can discard transport-specific or hidden fields. Create a new server instead.");
  }

  const base = ["mcpServers", name];
  const changes: string[] = [];
  let after = text;
  const write = (field: string, value: unknown) => {
    const nextValue = value === null ? undefined : value;
    if (JSON.stringify(current[field]) === JSON.stringify(nextValue)) return;
    after = setOrDelete(after, [...base, field], nextValue);
    changes.push(field === "alwaysLoad"
      ? "Always load"
      : field === "url"
        ? "URL"
        : field[0]!.toUpperCase() + field.slice(1));
  };

  // Omitted type is the documented stdio default. Do not add it during an unrelated edit;
  // keeping that byte-level choice avoids a noisy project diff.
  if (current.type !== undefined) write("type", input.type);
  if (input.type === "stdio") {
    write("command", input.command);
    write("args", input.args?.length ? input.args : undefined);
  } else {
    write("url", input.url);
  }
  write("timeout", input.timeout);
  write("alwaysLoad", input.alwaysLoad);
  return { after, changes };
}

function createDefinition(text: string, name: string, input: EditableMcpDefinition): { after: string; changes: string[] } {
  const root = parsedObject(text, ".mcp.json");
  if (serverMap(root)[name] !== undefined) throw new Error(`MCP server '${name}' already exists.`);
  return {
    after: setJSONPath(text, ["mcpServers", name], definitionObject(input)),
    changes: ["Server definition"],
  };
}

function deleteDefinition(text: string, name: string): { after: string; changes: string[] } {
  const root = parsedObject(text, ".mcp.json");
  if (serverMap(root)[name] === undefined) throw new Error(`MCP server '${name}' no longer exists.`);
  return { after: deleteJSONPath(text, ["mcpServers", name]), changes: ["Remove server definition"] };
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function setArray(text: string, key: string, values: string[]): string {
  return values.length > 0 ? setJSONPath(text, [key], values) : deleteJSONPath(text, [key]);
}

function accessDefinition(text: string, name: string, state: "approved" | "rejected" | "pending"): { after: string; changes: string[] } {
  const root = parsedObject(text, "settings.local.json");
  const enabled = stringArray(root.enabledMcpjsonServers).filter((entry) => entry !== name);
  const disabled = stringArray(root.disabledMcpjsonServers).filter((entry) => entry !== name);
  if (state === "approved") enabled.push(name);
  if (state === "rejected") disabled.push(name);
  let after = setArray(text, "enabledMcpjsonServers", enabled);
  after = setArray(after, "disabledMcpjsonServers", disabled);
  return { after, changes: [`Access: ${state === "pending" ? "Ask on next session" : state}`] };
}

function fingerprint(operation: McpProjectOperation, diff: Diff): string {
  return createHash("sha256")
    .update(JSON.stringify([operation, diff.files.map((file) => [file.path, file.before, file.after])]))
    .digest("hex");
}

export function planMcpProjectOperation(projectDir: string, rawOperation: McpProjectOperation): OperationPlan {
  const name = validateMcpName(rawOperation.name);
  const operation = rawOperation.action === "edit" || rawOperation.action === "create"
    ? { ...rawOperation, name, definition: validateEditableMcpDefinition(rawOperation.definition) }
    : { ...rawOperation, name };

  const projectPath = join(projectDir, ".mcp.json");
  const localSettingsPath = join(projectDir, ".claude", "settings.local.json");
  if (operation.action === "access") {
    const projectRoot = parsedObject(readCurrent(projectPath), ".mcp.json");
    if (serverMap(projectRoot)[name] === undefined) {
      throw new Error(`MCP server '${name}' is not a shared project definition.`);
    }
  }
  const path = operation.action === "access" ? localSettingsPath : projectPath;
  const before = readCurrent(path);
  const planned = operation.action === "edit"
    ? editDefinition(before, name, operation.definition)
    : operation.action === "create"
      ? createDefinition(before, name, operation.definition)
      : operation.action === "delete"
        ? deleteDefinition(before, name)
        : accessDefinition(before, name, operation.state);
  const summary = operation.action === "edit"
    ? `Update MCP server '${name}'`
    : operation.action === "create"
      ? `Add MCP server '${name}'`
      : operation.action === "delete"
        ? `Remove MCP server '${name}'`
        : `Set MCP access for '${name}' to ${operation.state}`;
  const diff = computeFileDiff({ path, after: planned.after, summary });
  const warnings = operation.action === "edit" || operation.action === "create"
    ? operation.definition.type === "stdio"
      ? ["Connecting this server starts the configured command as a local subprocess."]
      : ["Connecting this server makes network requests to the configured endpoint."]
    : operation.action === "delete"
      ? ["This removes the project definition, including any hidden environment or authentication fields it owns."]
      : [];
  return {
    diff,
    preview: {
      fingerprint: fingerprint(operation, diff),
      summary,
      changes: planned.changes,
      warnings,
      effect: "new-session",
    },
  };
}

export function applyMcpProjectOperation(
  projectDir: string,
  operation: McpProjectOperation,
  expectedFingerprint: string,
): ApplyResult {
  const plan = planMcpProjectOperation(projectDir, operation);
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

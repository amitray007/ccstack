import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { EditableMcpDefinition, McpOperationPreview } from "./mcp-mutations";
import { validateEditableMcpDefinition, validateMcpName } from "./mcp-mutations";
import { tolerantParseJSON } from "./jsonc-edit";

export type McpCliScope = "user" | "local";

export type McpCliOperation =
  | { action: "create"; scope: McpCliScope; name: string; definition: EditableMcpDefinition }
  | { action: "replace"; scope: McpCliScope; name: string; definition: EditableMcpDefinition }
  | { action: "delete"; scope: McpCliScope; name: string };

type McpCliRequestContext = {
  userDir: string;
  projectDir?: string;
};

export type McpCliOperationRequest =
  | (Extract<McpCliOperation, { action: "create" | "delete" }> & McpCliRequestContext)
  | (Extract<McpCliOperation, { action: "replace" }> & McpCliRequestContext & {
      originalDefinition: EditableMcpDefinition;
    });
type McpCliCommandRequest = Exclude<McpCliOperationRequest, { action: "replace" }>;

export interface McpCliOperationResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type McpCliOperationRunner = (
  request: McpCliOperationRequest,
) => Promise<McpCliOperationResult>;

export interface McpCliOperationPlan {
  operation: McpCliOperation;
  preview: McpOperationPreview;
  currentSignature?: string;
  originalDefinition?: EditableMcpDefinition;
}

type RawObject = Record<string, unknown>;

const OUTPUT_LIMIT = 24_000;
const OPERATION_TIMEOUT_MS = 120_000;

function isRecord(value: unknown): value is RawObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseMcpCliOperation(value: unknown): McpCliOperation {
  if (!isRecord(value) || (value.action !== "create" && value.action !== "replace" && value.action !== "delete")
    || (value.scope !== "user" && value.scope !== "local") || typeof value.name !== "string") {
    throw new Error("A valid User or Local MCP operation is required.");
  }
  const name = validateMcpName(value.name);
  if (value.action === "delete") return { action: "delete", scope: value.scope, name };
  if (!isRecord(value.definition)) throw new Error("A server definition is required.");
  const args = value.definition.args;
  if (args !== undefined && (!Array.isArray(args) || !args.every((entry) => typeof entry === "string"))) {
    throw new Error("Arguments must be strings.");
  }
  const definition = validateEditableMcpDefinition({
    type: value.definition.type as EditableMcpDefinition["type"],
    command: typeof value.definition.command === "string" ? value.definition.command : undefined,
    args: args as string[] | undefined,
    url: typeof value.definition.url === "string" ? value.definition.url : undefined,
    timeout: value.definition.timeout === null || typeof value.definition.timeout === "number"
      ? value.definition.timeout
      : undefined,
    alwaysLoad: value.definition.alwaysLoad === null || typeof value.definition.alwaysLoad === "boolean"
      ? value.definition.alwaysLoad
      : undefined,
  });
  if (definition.type === "ws") {
    throw new Error("Claude CLI cannot add WebSocket MCP servers. Use Project scope for WebSocket definitions.");
  }
  if (definition.timeout !== undefined && definition.timeout !== null) {
    throw new Error("Claude CLI does not expose MCP timeout configuration. Use Project scope for this field.");
  }
  if (definition.alwaysLoad !== undefined && definition.alwaysLoad !== null) {
    throw new Error("Claude CLI does not expose always-load configuration. Use Project scope for this field.");
  }
  return { action: value.action, scope: value.scope, name, definition };
}

export function planMcpCliOperation(
  rawOperation: McpCliOperation,
  currentSignature?: string,
  originalDefinition?: EditableMcpDefinition,
): McpCliOperationPlan {
  const operation = parseMcpCliOperation(rawOperation);
  if (operation.action === "create" && currentSignature) {
    throw new Error(`MCP server '${operation.name}' already exists in ${operation.scope} scope.`);
  }
  if (operation.action === "delete" && !currentSignature) {
    throw new Error(`MCP server '${operation.name}' no longer exists in ${operation.scope} scope.`);
  }
  if (operation.action === "replace" && (!currentSignature || !originalDefinition)) {
    throw new Error(`MCP server '${operation.name}' cannot be safely replaced in ${operation.scope} scope.`);
  }
  if (operation.action === "replace"
    && comparableDefinition(operation.definition) === comparableDefinition(originalDefinition!)) {
    throw new Error("No editable MCP fields changed.");
  }
  const adding = operation.action === "create";
  const replacing = operation.action === "replace";
  const summary = adding
    ? `Add ${operation.scope} MCP server '${operation.name}'`
    : replacing
      ? `Update ${operation.scope} MCP server '${operation.name}'`
    : `Remove ${operation.scope} MCP server '${operation.name}'`;
  const warnings = adding
    ? operation.definition.type === "stdio"
      ? ["Connecting this server starts the configured command as a local subprocess."]
      : ["Connecting this server makes network requests to the configured endpoint."]
    : replacing
      ? [
          "Claude CLI applies this as a remove-and-add replacement. If adding the new definition fails, ccstack attempts to restore the previous definition.",
          operation.definition.type === "stdio"
            ? "Connecting this server starts the configured command as a local subprocess."
            : "Connecting this server makes network requests to the configured endpoint.",
        ]
    : ["Claude will remove this definition from its private configuration. ccstack cannot undo this operation."];
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([operation, currentSignature ?? null]))
    .digest("hex");
  return {
    operation,
    preview: {
      fingerprint,
      summary,
      changes: [adding ? "Server definition" : replacing ? "Replace server definition" : "Remove server definition"],
      warnings,
      effect: "new-session",
    },
    currentSignature,
    originalDefinition,
  };
}

function comparableDefinition(definition: EditableMcpDefinition): string {
  return JSON.stringify({
    type: definition.type,
    command: definition.command || undefined,
    args: definition.args?.length ? definition.args : undefined,
    url: definition.url || undefined,
  });
}

function rawMcpDefinition(
  userDir: string,
  scope: McpCliScope,
  name: string,
  projectDir?: string,
): RawObject | undefined {
  const path = join(dirname(userDir), ".claude.json");
  if (!existsSync(path)) return undefined;
  const parsed = tolerantParseJSON(readFileSync(path, "utf8"));
  if (parsed.errors.length > 0 || !isRecord(parsed.value)) return undefined;
  const root = parsed.value;
  const map = scope === "user"
    ? root.mcpServers
    : projectDir && isRecord(root.projects) && isRecord(root.projects[projectDir])
      ? root.projects[projectDir].mcpServers
      : undefined;
  if (!isRecord(map) || !isRecord(map[name])) return undefined;
  return map[name];
}

export function mcpCliDefinitionSignature(
  userDir: string,
  scope: McpCliScope,
  name: string,
  projectDir?: string,
): string | undefined {
  const raw = rawMcpDefinition(userDir, scope, name, projectDir);
  return raw ? createHash("sha256").update(JSON.stringify(raw)).digest("hex") : undefined;
}

export function mcpCliEditableDefinition(
  userDir: string,
  scope: McpCliScope,
  name: string,
  projectDir?: string,
): EditableMcpDefinition | undefined {
  const raw = rawMcpDefinition(userDir, scope, name, projectDir);
  if (!raw) return undefined;
  const supported = new Set(["type", "command", "args", "url"]);
  if (Object.keys(raw).some((key) => !supported.has(key))) return undefined;
  const rawType = raw.type === undefined ? "stdio" : raw.type === "streamable-http" ? "http" : raw.type;
  if (rawType !== "stdio" && rawType !== "http" && rawType !== "sse") return undefined;
  const args = raw.args;
  if (args !== undefined && (!Array.isArray(args) || !args.every((entry) => typeof entry === "string"))) {
    return undefined;
  }
  try {
    return validateEditableMcpDefinition({
      type: rawType,
      command: typeof raw.command === "string" ? raw.command : undefined,
      args: args as string[] | undefined,
      url: typeof raw.url === "string" ? raw.url : undefined,
    });
  } catch {
    return undefined;
  }
}

export function mcpCliOperationArgs(request: McpCliOperationRequest): string[] {
  if (request.action === "replace") {
    throw new Error("Replacement operations require the guarded remove, add, and rollback sequence.");
  }
  if (request.action === "delete") {
    return ["claude", "mcp", "remove", "--scope", request.scope, request.name];
  }
  const { definition } = request;
  if (definition.type === "stdio") {
    return [
      "claude", "mcp", "add", "--scope", request.scope, request.name, "--",
      definition.command!,
      ...(definition.args ?? []),
    ];
  }
  return [
    "claude", "mcp", "add", "--scope", request.scope,
    "--transport", definition.type,
    request.name,
    definition.url!,
  ];
}

export async function runClaudeMcpOperation(
  request: McpCliOperationRequest,
): Promise<McpCliOperationResult> {
  if (request.scope === "local" && !request.projectDir) {
    return { exitCode: 2, stdout: "", stderr: "Local MCP operations require a selected project." };
  }
  if (request.action === "replace") {
    return runMcpReplacement(request);
  }
  return runClaudeMcpCommand(request);
}

export async function runMcpReplacement(
  request: Extract<McpCliOperationRequest, { action: "replace" }>,
  runCommand: (request: McpCliCommandRequest) => Promise<McpCliOperationResult> = runClaudeMcpCommand,
): Promise<McpCliOperationResult> {
    const removeResult = await runCommand({
      action: "delete",
      scope: request.scope,
      name: request.name,
      userDir: request.userDir,
      projectDir: request.projectDir,
    });
    if (removeResult.exitCode !== 0) return removeResult;
    const addResult = await runCommand({
      action: "create",
      scope: request.scope,
      name: request.name,
      definition: request.definition,
      userDir: request.userDir,
      projectDir: request.projectDir,
    });
    if (addResult.exitCode === 0) {
      return {
        exitCode: 0,
        stdout: [removeResult.stdout, addResult.stdout].filter(Boolean).join("\n"),
        stderr: "",
      };
    }
    const rollback = await runCommand({
      action: "create",
      scope: request.scope,
      name: request.name,
      definition: request.originalDefinition,
      userDir: request.userDir,
      projectDir: request.projectDir,
    });
    return {
      exitCode: addResult.exitCode,
      stdout: addResult.stdout,
      stderr: rollback.exitCode === 0
        ? `${addResult.stderr || "Claude could not add the replacement."} The previous definition was restored.`
        : `${addResult.stderr || "Claude could not add the replacement."} Restoring the previous definition also failed: ${rollback.stderr || rollback.stdout || `status ${rollback.exitCode}`}`,
    };
}

async function runClaudeMcpCommand(
  request: McpCliCommandRequest,
): Promise<McpCliOperationResult> {
  const processHandle = Bun.spawn(mcpCliOperationArgs(request), {
    cwd: request.scope === "local" ? request.projectDir : request.userDir,
    env: {
      ...process.env,
      CLAUDE_CONFIG_DIR: request.userDir,
      NO_COLOR: "1",
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    processHandle.kill();
  }, OPERATION_TIMEOUT_MS);

  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(processHandle.stdout).text(),
      new Response(processHandle.stderr).text(),
      processHandle.exited,
    ]);
    return {
      exitCode: timedOut ? 124 : exitCode,
      stdout: cleanOutput(stdout),
      stderr: timedOut
        ? "Claude MCP operation timed out after two minutes."
        : cleanOutput(stderr),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function cleanOutput(value: string): string {
  return value.replaceAll("\r", "").trim().slice(0, OUTPUT_LIMIT);
}

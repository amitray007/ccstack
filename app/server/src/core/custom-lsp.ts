import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import type { Diff } from "./diff";
import { computeMultiFileDiff } from "./dry-run";

export type CustomLspScope = "user" | "project" | "local";

export interface CustomLspDefinition {
  name: string;
  command: string;
  args: string[];
  extensionToLanguage: Record<string, string>;
  diagnostics?: boolean;
  workspaceFolder?: string;
  startupTimeout?: number;
  shutdownTimeout?: number;
  restartOnCrash?: boolean;
  maxRestarts?: number;
}

export interface CustomLspOperation {
  scope: CustomLspScope;
  projectDir?: string;
  marketplaceName?: string;
  definition: CustomLspDefinition;
}

export interface ReviewedCustomLspOperation extends CustomLspOperation {
  marketplaceName: string;
}

export interface CustomLspPlan {
  operation: ReviewedCustomLspOperation;
  pluginName: string;
  pluginId: string;
  sourceRoot: string;
  pluginRoot: string;
  diff: Diff;
  fingerprint: string;
  commands: string[][];
  warnings: string[];
}

export interface CustomLspInstallResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  cleanupSucceeded: boolean;
}

export type CustomLspInstallRunner = (
  plan: CustomLspPlan,
  userDir: string,
) => Promise<CustomLspInstallResult>;

const MARKETPLACE_PREFIX = "ccstack-lsp-";
const OUTPUT_LIMIT = 24_000;
const OPERATION_TIMEOUT_MS = 120_000;

export function planCustomLsp(
  userDir: string,
  operation: CustomLspOperation,
  idFactory: () => string = () => randomBytes(4).toString("hex"),
): CustomLspPlan {
  const definition = validateDefinition(operation.definition);
  if ((operation.scope === "project" || operation.scope === "local") && !operation.projectDir) {
    throw new Error(`${operation.scope} scope requires a selected project.`);
  }

  const pluginName = `ccstack-lsp-${definition.name}`;
  const marketplaceName = operation.marketplaceName ?? `${MARKETPLACE_PREFIX}${definition.name}-${idFactory()}`;
  if (!new RegExp(`^${MARKETPLACE_PREFIX}[a-z0-9-]+-[a-f0-9]{8}$`).test(marketplaceName)) {
    throw new Error("The reviewed marketplace identifier is invalid. Prepare the change again.");
  }

  const sourceRoot = customLspSourceRoot({
    userDir,
    projectDir: operation.projectDir,
    scope: operation.scope,
    pluginName,
  });
  const pluginRoot = join(sourceRoot, "plugins", pluginName);
  const pluginId = `${pluginName}@${marketplaceName}`;
  const description = `Custom ${definition.name} language server managed by ccstack`;
  const marketplace = {
    name: marketplaceName,
    owner: { name: "ccstack" },
    metadata: { description: "Local custom LSP plugins authored by ccstack" },
    plugins: [{
      name: pluginName,
      source: `./plugins/${pluginName}`,
      description,
      version: "1.0.0",
    }],
  };
  const manifest = {
    name: pluginName,
    displayName: definition.name,
    description,
    version: "1.0.0",
    lspServers: "./.lsp.json",
    ccstack: {
      kind: "custom-lsp",
      schemaVersion: 1,
      sourceRoot,
    },
  };
  const server = {
    command: definition.command,
    extensionToLanguage: definition.extensionToLanguage,
    ...(definition.args.length ? { args: definition.args } : {}),
    ...(definition.diagnostics === undefined ? {} : { diagnostics: definition.diagnostics }),
    ...(definition.workspaceFolder ? { workspaceFolder: definition.workspaceFolder } : {}),
    ...(definition.startupTimeout === undefined ? {} : { startupTimeout: definition.startupTimeout }),
    ...(definition.shutdownTimeout === undefined ? {} : { shutdownTimeout: definition.shutdownTimeout }),
    ...(definition.restartOnCrash === undefined ? {} : { restartOnCrash: definition.restartOnCrash }),
    ...(definition.maxRestarts === undefined ? {} : { maxRestarts: definition.maxRestarts }),
  };

  const proposals = [
    {
      path: join(sourceRoot, ".claude-plugin", "marketplace.json"),
      after: jsonFile(marketplace),
    },
    {
      path: join(pluginRoot, ".claude-plugin", "plugin.json"),
      after: jsonFile(manifest),
    },
    {
      path: join(pluginRoot, ".lsp.json"),
      after: jsonFile({ [definition.name]: server }),
    },
  ];
  const diff = computeMultiFileDiff(
    `Create custom LSP '${definition.name}' at ${scopeLabel(operation.scope)} scope`,
    proposals,
  );

  const changedExisting = diff.files.filter((file) => file.before !== undefined && file.before !== file.after);
  if (changedExisting.length > 0) {
    throw new Error(`A different custom LSP named '${definition.name}' already exists in this scope.`);
  }

  const reviewedOperation: ReviewedCustomLspOperation = {
    ...operation,
    marketplaceName,
    definition,
  };
  const commands = [
    ["claude", "plugin", "validate", pluginRoot],
    ["claude", "plugin", "marketplace", "add", sourceRoot, "--scope", operation.scope],
    ["claude", "plugin", "install", pluginId, "--scope", operation.scope],
  ];
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ operation: reviewedOperation, diff }))
    .digest("hex");

  return {
    operation: reviewedOperation,
    pluginName,
    pluginId,
    sourceRoot,
    pluginRoot,
    diff,
    fingerprint,
    commands,
    warnings: [
      "The marketplace declaration follows this scope; Claude's materialized marketplace cache is still shared by this user.",
      "The language-server command runs with your user permissions when Claude opens a matching file.",
    ],
  };
}

export function customLspSourceRoot(input: {
  userDir: string;
  projectDir?: string;
  scope: CustomLspScope;
  pluginName: string;
}): string {
  if (input.scope === "user") return join(input.userDir, "ccstack", "lsp", input.pluginName);
  if (!input.projectDir) throw new Error(`${input.scope} scope requires a selected project.`);
  if (input.scope === "project") {
    return join(input.projectDir, ".ccstack", "lsp", input.pluginName);
  }
  const projectKey = createHash("sha256").update(input.projectDir).digest("hex").slice(0, 12);
  return join(input.userDir, "ccstack", "projects", projectKey, "lsp", input.pluginName);
}

export async function runClaudeCustomLspInstall(
  plan: CustomLspPlan,
  userDir: string,
): Promise<CustomLspInstallResult> {
  const outputs: string[] = [];
  for (let index = 0; index < plan.commands.length; index += 1) {
    const command = plan.commands[index]!;
    const result = await runCommand(command, {
      cwd: plan.operation.scope === "user" ? userDir : plan.operation.projectDir!,
      userDir,
    });
    if (result.stdout) outputs.push(result.stdout);
    if (result.exitCode !== 0) {
      const cleanupSucceeded = index === 0
        ? true
        : (await runCommand(
          [
            "claude",
            "plugin",
            "marketplace",
            "remove",
            plan.operation.marketplaceName,
            "--scope",
            plan.operation.scope,
          ],
          {
            cwd: plan.operation.scope === "user" ? userDir : plan.operation.projectDir!,
            userDir,
          },
        )).exitCode === 0;
      return {
        exitCode: result.exitCode,
        stdout: outputs.join("\n").slice(0, OUTPUT_LIMIT),
        stderr: result.stderr || `Claude exited with status ${result.exitCode}.`,
        cleanupSucceeded,
      };
    }
  }
  return {
    exitCode: 0,
    stdout: outputs.join("\n").slice(0, OUTPUT_LIMIT),
    stderr: "",
    cleanupSucceeded: true,
  };
}

async function runCommand(
  command: string[],
  input: { cwd: string; userDir: string },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const processHandle = Bun.spawn(command, {
    cwd: input.cwd,
    env: {
      ...process.env,
      CLAUDE_CONFIG_DIR: input.userDir,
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
      stderr: timedOut ? "Claude plugin operation timed out after two minutes." : cleanOutput(stderr),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function validateDefinition(input: CustomLspDefinition): CustomLspDefinition {
  const name = input.name.trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error("Server name must use lowercase letters, numbers, and single hyphens.");
  }
  const command = input.command.trim();
  if (!command) throw new Error("Command is required.");
  if (command.includes(" ") && !command.startsWith("/")) {
    throw new Error("Command must not contain spaces. Put command arguments on separate lines.");
  }
  if (!Array.isArray(input.args) || input.args.some((arg) => typeof arg !== "string")) {
    throw new Error("Arguments must be strings.");
  }
  if (!input.extensionToLanguage || Object.keys(input.extensionToLanguage).length === 0) {
    throw new Error("Add at least one extension and language mapping.");
  }
  const mappings: Record<string, string> = {};
  for (const [rawExtension, rawLanguage] of Object.entries(input.extensionToLanguage)) {
    const extension = rawExtension.trim();
    const language = rawLanguage.trim();
    if (!extension.startsWith(".") || extension.length < 2 || /[/*?[\]]/.test(extension)) {
      throw new Error(`'${extension || rawExtension}' is not a valid file extension.`);
    }
    if (!language) throw new Error(`Language id is required for '${extension}'.`);
    const normalized = extension.toLowerCase();
    if (Object.keys(mappings).some((entry) => entry.toLowerCase() === normalized)) {
      throw new Error(`'${extension}' duplicates another extension after case normalization.`);
    }
    mappings[extension] = language;
  }
  validatePositiveInteger("Startup timeout", input.startupTimeout);
  validatePositiveInteger("Shutdown timeout", input.shutdownTimeout);
  if (input.maxRestarts !== undefined && (!Number.isInteger(input.maxRestarts) || input.maxRestarts < 0)) {
    throw new Error("Max restarts must be a non-negative integer.");
  }
  return {
    ...input,
    name,
    command,
    args: input.args.map((arg) => arg.trim()).filter(Boolean),
    extensionToLanguage: mappings,
    workspaceFolder: input.workspaceFolder?.trim() || undefined,
  };
}

function validatePositiveInteger(label: string, value: number | undefined): void {
  if (value !== undefined && (!Number.isInteger(value) || value <= 0)) {
    throw new Error(`${label} must be a positive integer.`);
  }
}

function jsonFile(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function scopeLabel(scope: CustomLspScope): string {
  if (scope === "user") return "Global · User";
  return scope === "project" ? "Project · shared" : "Local · private";
}

function cleanOutput(value: string): string {
  return value.replaceAll("\r", "").trim().slice(0, OUTPUT_LIMIT);
}

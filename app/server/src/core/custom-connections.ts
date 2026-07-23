import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import type { Diff } from "./diff";
import { computeMultiFileDiff } from "./dry-run";

export type CustomConnectionKind = "monitor" | "channel";
export type CustomConnectionScope = "user" | "project" | "local";
export type CustomConnectionMode = "create" | "update";

export interface CustomMonitorDefinition {
  name: string;
  command: string;
  description: string;
  when: "always" | `on-skill-invoke:${string}`;
}

export interface CustomChannelDefinition {
  name: string;
  displayName: string;
  transport: "stdio" | "http";
  command?: string;
  args: string[];
  url?: string;
}

export interface CustomConnectionOperation {
  kind: CustomConnectionKind;
  mode: CustomConnectionMode;
  scope: CustomConnectionScope;
  projectDir?: string;
  marketplaceName?: string;
  pluginName?: string;
  definition: CustomMonitorDefinition | CustomChannelDefinition;
}

export interface ReviewedCustomConnectionOperation extends CustomConnectionOperation {
  marketplaceName: string;
  pluginName: string;
}

export interface CustomConnectionPlan {
  operation: ReviewedCustomConnectionOperation;
  pluginId: string;
  sourceRoot: string;
  pluginRoot: string;
  diff: Diff;
  fingerprint: string;
  commands: string[][];
  warnings: string[];
}

export interface CustomConnectionInstallResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  cleanupSucceeded: boolean;
}

export type CustomConnectionInstallRunner = (
  plan: CustomConnectionPlan,
  userDir: string,
) => Promise<CustomConnectionInstallResult>;

const OUTPUT_LIMIT = 24_000;
const OPERATION_TIMEOUT_MS = 120_000;

export function planCustomConnection(
  userDir: string,
  operation: CustomConnectionOperation,
  idFactory: () => string = () => randomBytes(4).toString("hex"),
): CustomConnectionPlan {
  if ((operation.scope === "project" || operation.scope === "local") && !operation.projectDir) {
    throw new Error(`${operation.scope} scope requires a selected project.`);
  }
  const monitorDefinition = operation.kind === "monitor"
    ? validateMonitor(operation.definition)
    : undefined;
  const channelDefinition = operation.kind === "channel"
    ? validateChannel(operation.definition)
    : undefined;
  const definition = monitorDefinition ?? channelDefinition!;
  const slug = definition.name;
  const prefix = operation.kind === "monitor" ? "ccstack-monitor-" : "ccstack-channel-";
  const pluginName = operation.pluginName ?? `${prefix}${slug}`;
  if (!pluginName.startsWith(prefix) || !/^[a-z0-9-]+$/.test(pluginName)) {
    throw new Error("The reviewed plugin identifier is invalid. Prepare the change again.");
  }
  const marketplacePrefix = operation.kind === "monitor" ? "ccstack-monitors-" : "ccstack-channels-";
  const marketplaceName = operation.marketplaceName ??
    `${marketplacePrefix}${slug}-${idFactory()}`;
  if (!new RegExp(`^${marketplacePrefix}[a-z0-9-]+-[a-f0-9]{8}$`).test(marketplaceName)) {
    throw new Error("The reviewed marketplace identifier is invalid. Prepare the change again.");
  }

  const sourceRoot = customConnectionSourceRoot({
    userDir,
    projectDir: operation.projectDir,
    scope: operation.scope,
    kind: operation.kind,
    pluginName,
  });
  const pluginRoot = join(sourceRoot, "plugins", pluginName);
  const pluginId = `${pluginName}@${marketplaceName}`;
  const displayName = operation.kind === "monitor"
    ? monitorDefinition!.name
    : channelDefinition!.displayName;
  const description = operation.kind === "monitor"
    ? `Custom ${monitorDefinition!.name} monitor managed by ccstack`
    : `Custom ${channelDefinition!.displayName} channel binding managed by ccstack`;
  const marketplace = {
    name: marketplaceName,
    owner: { name: "ccstack" },
    metadata: {
      description: operation.kind === "monitor"
        ? "Local monitor plugins authored by ccstack"
        : "Local channel plugins authored by ccstack",
    },
    plugins: [{
      name: pluginName,
      source: `./plugins/${pluginName}`,
      description,
      version: "1.0.0",
    }],
  };
  const manifest = operation.kind === "monitor"
    ? {
        name: pluginName,
        displayName,
        description,
        version: "1.0.0",
        monitors: "./monitors/monitors.json",
        ccstack: {
          kind: "custom-monitor",
          schemaVersion: 1,
          sourceRoot,
        },
      }
    : {
        name: pluginName,
        displayName,
        description,
        version: "1.0.0",
        mcpServers: {
          [channelDefinition!.name]: channelDefinition!.transport === "stdio"
            ? {
                command: channelDefinition!.command,
                ...(channelDefinition!.args.length ? { args: channelDefinition!.args } : {}),
              }
            : {
                type: "http",
                url: channelDefinition!.url,
              },
        },
        channels: [{
          server: channelDefinition!.name,
          displayName: channelDefinition!.displayName,
        }],
        ccstack: {
          kind: "custom-channel",
          schemaVersion: 1,
          sourceRoot,
        },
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
    ...(operation.kind === "monitor"
      ? [{
          path: join(pluginRoot, "monitors", "monitors.json"),
          after: jsonFile([monitorDefinition]),
        }]
      : []),
  ];
  const diff = computeMultiFileDiff(
    `${operation.mode === "create" ? "Create" : "Update"} custom ${operation.kind} '${definition.name}' at ${scopeLabel(operation.scope)} scope`,
    proposals,
  );
  if (operation.mode === "create") {
    const changedExisting = diff.files.filter((file) =>
      file.before !== undefined && file.before !== file.after
    );
    if (changedExisting.length > 0) {
      throw new Error(`A different custom ${operation.kind} named '${definition.name}' already exists in this scope.`);
    }
  } else {
    if (diff.files.some((file) => file.before === undefined)) {
      throw new Error(`The authored ${operation.kind} source is incomplete. Recreate it instead of editing.`);
    }
    const currentManifest = diff.files.find((file) =>
      file.path.endsWith("/.claude-plugin/plugin.json")
    )?.before;
    if (!currentManifest?.includes(`"kind": "custom-${operation.kind}"`)) {
      throw new Error("Only ccstack-authored definitions can be edited here.");
    }
  }

  const reviewedOperation: ReviewedCustomConnectionOperation = {
    ...operation,
    marketplaceName,
    pluginName,
    definition,
  };
  const commands = operation.mode === "create"
    ? [
        ["claude", "plugin", "validate", pluginRoot],
        ["claude", "plugin", "marketplace", "add", sourceRoot, "--scope", operation.scope],
        ["claude", "plugin", "install", pluginId, "--scope", operation.scope],
      ]
    : [
        ["claude", "plugin", "validate", pluginRoot],
        ["claude", "plugin", "update", pluginId, "--scope", operation.scope],
      ];
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ operation: reviewedOperation, diff }))
    .digest("hex");
  const warnings = operation.kind === "monitor"
    ? [
        "This command runs unsandboxed with your user permissions for the lifetime of a Claude session.",
        "Every stdout line is injected into Claude context. Disablement cannot stop a monitor already running.",
        "Monitor changes require a new Claude session.",
      ]
    : [
        "This plugin only binds a server that already implements Claude's experimental channel protocol.",
        "Inbound events require this plugin in the next session's --channels launch flag.",
        "Channel credentials are managed by Claude and are never read by ccstack.",
      ];

  return {
    operation: reviewedOperation,
    pluginId,
    sourceRoot,
    pluginRoot,
    diff,
    fingerprint,
    commands,
    warnings,
  };
}

export function customConnectionSourceRoot(input: {
  userDir: string;
  projectDir?: string;
  scope: CustomConnectionScope;
  kind: CustomConnectionKind;
  pluginName: string;
}) {
  const directory = input.kind === "monitor" ? "monitors" : "channels";
  if (input.scope === "user") return join(input.userDir, "ccstack", directory, input.pluginName);
  if (!input.projectDir) throw new Error(`${input.scope} scope requires a selected project.`);
  if (input.scope === "project") {
    return join(input.projectDir, ".ccstack", directory, input.pluginName);
  }
  const projectKey = createHash("sha256").update(input.projectDir).digest("hex").slice(0, 12);
  return join(input.userDir, "ccstack", "projects", projectKey, directory, input.pluginName);
}

export async function runClaudeCustomConnectionInstall(
  plan: CustomConnectionPlan,
  userDir: string,
): Promise<CustomConnectionInstallResult> {
  const outputs: string[] = [];
  for (let index = 0; index < plan.commands.length; index += 1) {
    const result = await runCommand(plan.commands[index]!, {
      cwd: plan.operation.scope === "user" ? userDir : plan.operation.projectDir!,
      userDir,
    });
    if (result.stdout) outputs.push(result.stdout);
    if (result.exitCode !== 0) {
      const cleanupSucceeded = plan.operation.mode === "update" || index === 0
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
  const handle = Bun.spawn(command, {
    cwd: input.cwd,
    env: { ...process.env, CLAUDE_CONFIG_DIR: input.userDir, NO_COLOR: "1" },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    handle.kill();
  }, OPERATION_TIMEOUT_MS);
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(handle.stdout).text(),
      new Response(handle.stderr).text(),
      handle.exited,
    ]);
    return {
      exitCode: timedOut ? 124 : exitCode,
      stdout: cleanOutput(stdout),
      stderr: timedOut
        ? "Claude plugin operation timed out after two minutes."
        : cleanOutput(stderr),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function validateMonitor(
  raw: CustomConnectionOperation["definition"],
): CustomMonitorDefinition {
  if (!isMonitorDefinition(raw)) throw new Error("Monitor definition is invalid.");
  const name = validateName(raw.name);
  const command = raw.command.trim();
  const description = raw.description.trim();
  if (!command) throw new Error("Monitor command is required.");
  if (!description) throw new Error("Monitor description is required.");
  if (
    raw.when !== "always" &&
    (!raw.when.startsWith("on-skill-invoke:") ||
      !raw.when.slice("on-skill-invoke:".length).trim())
  ) throw new Error("Choose Always or provide a skill name for deferred arming.");
  return { name, command, description, when: raw.when };
}

function validateChannel(
  raw: CustomConnectionOperation["definition"],
): CustomChannelDefinition {
  if (!isChannelDefinition(raw)) throw new Error("Channel definition is invalid.");
  const name = validateName(raw.name);
  const displayName = raw.displayName.trim();
  if (!displayName) throw new Error("Channel display name is required.");
  if (raw.transport === "stdio") {
    const command = raw.command?.trim();
    if (!command) throw new Error("A stdio channel needs a command.");
    return {
      name,
      displayName,
      transport: "stdio",
      command,
      args: raw.args.map((arg) => arg.trim()).filter(Boolean),
    };
  }
  const url = raw.url?.trim();
  if (!url) throw new Error("An HTTP channel needs a URL.");
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Enter a valid HTTP or HTTPS channel URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Channel URL must use HTTP or HTTPS.");
  }
  return { name, displayName, transport: "http", url, args: [] };
}

function validateName(raw: string) {
  const name = raw.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error("Name must use lowercase letters, numbers, and single hyphens.");
  }
  return name;
}

function isMonitorDefinition(
  value: CustomConnectionOperation["definition"],
): value is CustomMonitorDefinition {
  return "command" in value && "description" in value && "when" in value;
}

function isChannelDefinition(
  value: CustomConnectionOperation["definition"],
): value is CustomChannelDefinition {
  return "transport" in value && "displayName" in value;
}

function scopeLabel(scope: CustomConnectionScope) {
  return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local";
}

function jsonFile(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function cleanOutput(value: string) {
  return value.replaceAll("\r", "").trim().slice(0, OUTPUT_LIMIT);
}

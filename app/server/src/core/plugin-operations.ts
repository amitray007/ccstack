export type PluginOperationAction = "install" | "update" | "uninstall";
export type PluginOperationScope = "user" | "project" | "local" | "managed";

export interface PluginOperationRequest {
  action: PluginOperationAction;
  pluginId: string;
  scope: PluginOperationScope;
  userDir: string;
  projectDir?: string;
  keepData?: boolean;
}

export interface PluginOperationResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type PluginOperationRunner = (
  request: PluginOperationRequest,
) => Promise<PluginOperationResult>;

const OUTPUT_LIMIT = 24_000;
const OPERATION_TIMEOUT_MS = 120_000;

export function pluginOperationArgs(request: PluginOperationRequest): string[] {
  const args = ["claude", "plugin", request.action, request.pluginId, "--scope", request.scope];
  if (request.action === "uninstall" && request.keepData !== false) args.push("--keep-data");
  return args;
}

export async function runClaudePluginOperation(
  request: PluginOperationRequest,
): Promise<PluginOperationResult> {
  const processHandle = Bun.spawn(pluginOperationArgs(request), {
    cwd: request.scope === "project" || request.scope === "local"
      ? request.projectDir
      : request.userDir,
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
        ? "Claude plugin operation timed out after two minutes."
        : cleanOutput(stderr),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function cleanOutput(value: string): string {
  return value
    .replaceAll("\r", "")
    .trim()
    .slice(0, OUTPUT_LIMIT);
}

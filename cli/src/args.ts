/**
 * Hand-rolled parser for ccstack's deliberately small lifecycle surface.
 *
 * `ccstack` and `ccstack web start` launch the background service. `ccstack serve`
 * keeps it attached to the current terminal for development and troubleshooting.
 */
export type CliCommand = "start" | "serve" | "stop" | "status" | "doctor";

export interface ParsedArgs {
  command: CliCommand;
  claudeDir?: string;
  port?: number;
  noOpen: boolean;
  json: boolean;
  version: boolean;
  help: boolean;
  /** Internal foreground entry used by the detached background launcher. */
  internalServe: boolean;
}

export class ArgParseError extends Error {}

export function parseArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = {
    command: "start",
    noOpen: false,
    json: false,
    version: false,
    help: false,
    internalServe: false,
  };
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    switch (arg) {
      case "--":
        break;
      case "--claude-dir": {
        const value = argv[++i];
        if (!value) throw new ArgParseError("--claude-dir requires a path argument");
        result.claudeDir = value;
        break;
      }
      case "--port": {
        const value = argv[++i];
        if (!value) throw new ArgParseError("--port requires a number argument");
        const port = Number(value);
        if (!Number.isInteger(port) || port <= 0 || port > 65535) {
          throw new ArgParseError(`--port must be an integer 1-65535, got "${value}"`);
        }
        result.port = port;
        break;
      }
      case "--no-open":
        result.noOpen = true;
        break;
      case "--json":
        result.json = true;
        break;
      case "--version":
      case "-V":
        result.version = true;
        break;
      case "--help":
      case "-h":
        result.help = true;
        break;
      case "__serve":
        result.internalServe = true;
        result.command = "serve";
        break;
      default:
        if (arg.startsWith("-")) throw new ArgParseError(`Unknown option: ${arg}`);
        positionals.push(arg);
    }
  }

  result.command = parseCommand(positionals, result.internalServe);
  if (positionals.length === 1 && positionals[0] === "help") result.help = true;
  if (result.help || result.version) return result;

  if (result.command !== "start" && result.command !== "serve") {
    if (result.port !== undefined) {
      throw new ArgParseError(`--port is not valid with ${result.command}`);
    }
    if (result.noOpen) {
      throw new ArgParseError(`--no-open is not valid with ${result.command}`);
    }
  }
  if (result.json && !["stop", "status", "doctor"].includes(result.command)) {
    throw new ArgParseError(`--json is not valid with ${result.command}`);
  }

  return result;
}

function parseCommand(positionals: string[], internalServe: boolean): CliCommand {
  if (internalServe) {
    if (positionals.length > 0) {
      throw new ArgParseError(`__serve does not accept an action: ${positionals.join(" ")}`);
    }
    return "serve";
  }
  if (positionals.length === 0) return "start";
  if (positionals[0] === "help") return "start";
  if (positionals.length === 1) {
    const command = positionals[0];
    if (command === "start" || command === "serve" || command === "stop" ||
      command === "status" || command === "doctor") {
      return command;
    }
    if (command === "web") return "start";
  }
  if (positionals[0] === "web" && positionals.length === 2) {
    const action = positionals[1];
    if (action === "start") return "start";
    if (action === "stop") return "stop";
    if (action === "status") return "status";
  }
  throw new ArgParseError(`Unknown command: ${positionals.join(" ")}`);
}

export const HELP_TEXT = `ccstack — local Claude Code configuration control surface

Usage:
  ccstack [web] [start] [--claude-dir <directory>] [--port <number>] [--no-open]
  ccstack web stop | status [--claude-dir <directory>] [--json]
  ccstack stop | status [--claude-dir <directory>] [--json]
  ccstack doctor [--claude-dir <directory>] [--json]
  ccstack serve [--claude-dir <directory>] [--port <number>] [--no-open]

Running ccstack starts the local service in the background and opens the browser.
Use serve to keep the process attached to the terminal. The service binds to
localhost only. CCSTACK_CLAUDE_DIR or CLAUDE_CONFIG_DIR can select another
Claude configuration root.
`;

/**
 * Hand-rolled arg parser (D8 decision — the CLI surface is tiny; a framework is more API
 * than the whole surface needs).
 *
 * Usage: claude-stack [--claude-dir <path>] [--port <n>] [--no-open] [--version] [--help]
 */
export interface ParsedArgs {
  claudeDir?: string;
  port?: number;
  noOpen: boolean;
  version: boolean;
  help: boolean;
}

export class ArgParseError extends Error {}

export function parseArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = { noOpen: false, version: false, help: false };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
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
      case "--version":
        result.version = true;
        break;
      case "--help":
        result.help = true;
        break;
      default:
        throw new ArgParseError(`Unknown argument: ${arg}`);
    }
  }

  return result;
}

export const HELP_TEXT = `claude-stack [--claude-dir <path>] [--port <n>] [--no-open] [--version] [--help]

  --claude-dir <path>  Config root to control (default: $CLAUDE_CONFIG_DIR or ~/.claude)
  --port <n>           Port to serve on (default: a stable per-install port)
  --no-open            Don't open the browser automatically
  --version            Print the version and exit
  --help               Print this message and exit
`;

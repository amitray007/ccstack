import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * ConfigRoot — the single source of truth for "where is the Claude Code config we're
 * looking at". D5: never hardcode ~/.claude. Resolution order (first hit wins):
 *   1. --claude-dir <path>          (cliFlag)
 *   2. CCSTACK_CLAUDE_DIR           (env)
 *   3. CLAUDE_CONFIG_DIR            (env — the same lever Claude Code itself honours)
 *   4. ~/.claude                    (default)
 *
 * THIS IS THE ONLY FILE IN THE CODEBASE ALLOWED TO CALL homedir(). Enforced by the
 * `no-homedir-outside-config-root` eslint rule (R3). Every other module must receive a
 * ConfigRoot value threaded from startup — never resolve its own path to ~/.claude.
 */
export interface ConfigRoot {
  /** Absolute, resolved path to the config root (e.g. ~/.claude, or a fixture dir). */
  readonly path: string;
  /** Which resolution rule won — surfaced in the UI whenever it is not "default". */
  readonly source: "cli-flag" | "ccstack-env" | "claude-config-dir-env" | "default";
  /** Injected home used by path formats such as memory `@~/...` imports. */
  readonly homeDir: string;
}

export interface ResolveConfigRootInput {
  /** Value of --claude-dir, if the CLI parsed one. */
  cliFlag?: string | undefined;
  /** Injectable for tests — defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Injectable for tests — defaults to node:os homedir. */
  homedirFn?: () => string;
}

export function resolveConfigRoot(input: ResolveConfigRootInput = {}): ConfigRoot {
  const env = input.env ?? process.env;
  const homedirFn = input.homedirFn ?? homedir;
  const homeDir = homedirFn();

  if (input.cliFlag) {
    return { path: resolve(input.cliFlag), source: "cli-flag", homeDir };
  }
  if (env.CCSTACK_CLAUDE_DIR) {
    return { path: resolve(env.CCSTACK_CLAUDE_DIR), source: "ccstack-env", homeDir };
  }
  if (env.CLAUDE_CONFIG_DIR) {
    return { path: resolve(env.CLAUDE_CONFIG_DIR), source: "claude-config-dir-env", homeDir };
  }
  return { path: join(homeDir, ".claude"), source: "default", homeDir };
}

/** True when the active root is not the machine default — the UI must never hide this. */
export function isNonDefaultRoot(root: ConfigRoot): boolean {
  return root.source !== "default";
}

import { resolve } from "node:path";
import type { ConfigRoot } from "./config-root";

/**
 * Scope — where a piece of config lives. D2: this is a SEQUENCE (Scope[]), not a
 * {global, project} pair, even though the first build only ever populates two entries
 * (config root + one project). Nested ancestor-scope walking is deferred (future-scope FS-1),
 * but the type must not assume exactly two elements — retrofitting a pair into a chain later
 * is the expensive version of this change.
 */
export type ScopeKind = "user" | "project" | "local" | "managed";

export interface Scope {
  readonly kind: ScopeKind;
  /** Human label for the UI ("Global", the repo's directory name, …). */
  readonly label: string;
  /** Absolute directory this scope resolves settings/skills/agents/etc from. */
  readonly dir: string;
}

export interface ResolveScopesInput {
  configRoot: ConfigRoot;
  /** Current working directory — determines the initial project scope (D8 CLI behaviour). */
  cwd: string;
  /** Absolute repo root for cwd, if inside a git repo (undefined outside one). */
  gitRoot?: string | undefined;
}

/**
 * Build the scope sequence for the current run. First build: [user] or [user, project].
 * Order matters for display (config root first, most-local last is left to callers that need
 * precedence order — this list is discovery order, not precedence order; see the effective-
 * config engine in core/effective-config.ts for precedence).
 */
export function resolveScopes(input: ResolveScopesInput): Scope[] {
  const scopes: Scope[] = [
    { kind: "user", label: "Global", dir: input.configRoot.path },
  ];

  const projectDir = input.gitRoot ?? input.cwd;
  if (projectDir && resolve(projectDir) !== resolve(input.configRoot.path)) {
    scopes.push({
      kind: "project",
      label: projectDir.split("/").filter(Boolean).at(-1) ?? projectDir,
      dir: projectDir,
    });
  }

  return scopes;
}

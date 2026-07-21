import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute } from "node:path";

export interface ProjectContext {
  /** Canonical project root used by all project-scoped reads and writes. */
  dir: string;
  label: string;
  /** True when the selected folder was inside a Git worktree and was normalized to its root. */
  isGitRepository: boolean;
}

export class ProjectContextError extends Error {}

/**
 * Resolve an absolute folder supplied by the local user into a stable project context.
 * Nested folders inside a Git worktree intentionally collapse to the nearest repository root,
 * matching Claude Code's project-scope discovery. A non-Git folder remains a valid project and
 * receives its own `.claude/` directory when the first project-scoped write is applied.
 */
export function resolveProjectContext(inputPath: string): ProjectContext {
  const trimmed = inputPath.trim();
  if (!trimmed) throw new ProjectContextError("Enter an absolute project folder path.");
  if (!isAbsolute(trimmed)) {
    throw new ProjectContextError("Project folder must be an absolute path.");
  }

  let selectedDir: string;
  try {
    selectedDir = realpathSync(trimmed);
    if (!statSync(selectedDir).isDirectory()) {
      throw new ProjectContextError("Project path must point to a folder.");
    }
  } catch (error) {
    if (error instanceof ProjectContextError) throw error;
    throw new ProjectContextError("Project folder does not exist or cannot be read.");
  }

  let current = selectedDir;
  while (true) {
    if (existsSync(`${current}/.git`)) {
      return { dir: current, label: basename(current), isGitRepository: true };
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return { dir: selectedDir, label: basename(selectedDir), isGitRepository: false };
}

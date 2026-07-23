import { readdirSync, statSync, lstatSync, realpathSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import type { Surface, SurfaceKind, ScopeName } from "./surface";
import { SURFACE_TIER } from "./surface";

/**
 * Scanner — discovery for the surfaces in surface-inventory.md, each typed with its tier
 * (R2). Read-only: this module never writes. Handles the pitfalls called out in skills.md §7
 * and agents.md §6 — symlinks (dedupe on realpath, record both paths), `.claude-plugin/
 * plugin.json` probing (a skill dir that is secretly a plugin), and directories that don't
 * exist (every "surface supported but empty" case from surface-inventory.md §3).
 */

export interface ScanInput {
  /** The config root (user scope) — e.g. ConfigRoot.path, or a fixture dir in tests. */
  userDir: string;
  /** Project scope dir, if any (D2: scope is a sequence; this scanner takes 0 or 1 for now). */
  projectDir?: string | undefined;
}

function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * @param linkAncestor The path whose symlink-ness determines isSymlink, and whose resolved
 *   real path prefixes realPath. For a skill this is the containing directory (skills.md
 *   §1.2 links the folder, not SKILL.md itself); for a single-file surface (agent,
 *   settings.json, …) it's the same as `path` and `suffixFromAncestor` is "".
 */
function makeFileSurface(
  kind: SurfaceKind,
  path: string,
  scope: ScopeName,
  identity: string,
  linkAncestor: string = path,
  suffixFromAncestor = "",
): Surface {
  const isSymlink = (() => {
    try {
      return lstatSync(linkAncestor).isSymbolicLink();
    } catch {
      return false;
    }
  })();
  const realPath = (() => {
    try {
      const realAncestor = realpathSync(linkAncestor);
      return suffixFromAncestor ? join(realAncestor, suffixFromAncestor) : realAncestor;
    } catch {
      return path;
    }
  })();
  return {
    tier: SURFACE_TIER[kind],
    kind,
    path,
    realPath,
    isSymlink,
    scope,
    identity,
  };
}

/** Discover SKILL.md-bearing directories one level under `skillsDir` (skills.md §1/§1.4). */
function scanSkills(skillsDir: string, scope: ScopeName): Surface[] {
  if (!isDir(skillsDir)) return [];
  const surfaces: Surface[] = [];
  const seenRealPaths = new Set<string>();

  for (const entry of safeReaddir(skillsDir)) {
    const entryDir = join(skillsDir, entry);
    if (!isDir(entryDir)) continue;

    const skillMd = join(entryDir, "SKILL.md");
    if (!isFile(skillMd)) continue;

    // §1.3: probe for a skills-directory plugin before classifying as a plain skill.
    const pluginManifest = join(entryDir, ".claude-plugin", "plugin.json");
    if (isFile(pluginManifest)) {
      // Not a plain skill — a plugin masquerading as a skill dir. Surface it distinctly by
      // skipping here; plugin discovery is a later unit's job (R1u/R2u), not F3's.
      continue;
    }

    const surface = makeFileSurface("skill", skillMd, scope, entry, entryDir, "SKILL.md");
    // §1.2: dedupe on realpath — two links to the same target load once.
    if (seenRealPaths.has(surface.realPath)) continue;
    seenRealPaths.add(surface.realPath);
    surfaces.push(surface);
  }

  return surfaces;
}

/** Discover *.md agent files recursively under `agentsDir` (agents.md §1/§6). */
function scanAgents(agentsDir: string, scope: ScopeName): Surface[] {
  if (!isDir(agentsDir)) return [];
  const surfaces: Surface[] = [];

  function walk(dir: string) {
    for (const entry of safeReaddir(dir)) {
      const full = join(dir, entry);
      if (isDir(full)) {
        walk(full);
      } else if (entry.endsWith(".md")) {
        surfaces.push(makeFileSurface("agent", full, scope, basename(entry, ".md")));
      }
    }
  }
  walk(agentsDir);
  return surfaces;
}

/** Discover *.md legacy command files, one level (commands.md — not recursive per docs). */
function scanCommands(commandsDir: string, scope: ScopeName): Surface[] {
  if (!isDir(commandsDir)) return [];
  const surfaces: Surface[] = [];
  for (const entry of safeReaddir(commandsDir)) {
    const full = join(commandsDir, entry);
    if (isFile(full) && entry.endsWith(".md")) {
      surfaces.push(makeFileSurface("command", full, scope, basename(entry, ".md")));
    }
  }
  return surfaces;
}

function scanSettingsFiles(dir: string, scope: ScopeName): Surface[] {
  const surfaces: Surface[] = [];
  const settingsPath = join(dir, "settings.json");
  if (isFile(settingsPath)) {
    surfaces.push(makeFileSurface("settings", settingsPath, scope, "settings.json"));
  }
  if (scope !== "user") {
    const localPath = join(dir, "settings.local.json");
    if (isFile(localPath)) {
      surfaces.push(makeFileSurface("settings", localPath, "local", "settings.local.json"));
    }
  }
  return surfaces;
}

function scanAgentMemory(memoryDir: string, scope: Extract<ScopeName, "user" | "project" | "local">) {
  if (!isDir(memoryDir)) return [];
  const surfaces: Surface[] = [];
  for (const agentName of safeReaddir(memoryDir)) {
    const agentDir = join(memoryDir, agentName);
    try {
      if (lstatSync(agentDir).isSymbolicLink() || !isDir(agentDir)) continue;
    } catch {
      continue;
    }
    const walk = (dir: string, relativeDir = "") => {
      for (const entry of safeReaddir(dir)) {
        const path = join(dir, entry);
        try {
          if (lstatSync(path).isSymbolicLink()) continue;
        } catch {
          continue;
        }
        const relativePath = relativeDir ? join(relativeDir, entry) : entry;
        if (isDir(path)) walk(path, relativePath);
        else if (isFile(path)) {
          surfaces.push(makeFileSurface(
            "agent-memory",
            path,
            scope,
            `${agentName}/${relativePath}`,
          ));
        }
      }
    };
    walk(agentDir);
  }
  return surfaces;
}

/** Full scan across the surfaces this unit covers. Later units add more SurfaceKinds. */
export function scan(input: ScanInput): Surface[] {
  const surfaces: Surface[] = [];

  // --- user scope ---
  surfaces.push(...scanSkills(join(input.userDir, "skills"), "user"));
  surfaces.push(...scanAgents(join(input.userDir, "agents"), "user"));
  surfaces.push(...scanCommands(join(input.userDir, "commands"), "user"));
  surfaces.push(...scanSettingsFiles(input.userDir, "user"));

  // ~/.claude.json lives ABOVE the .claude dir conventionally (sibling of userDir's parent);
  // callers pass userDir = <root>/.claude, so claude.json is <root>/../.claude.json in the
  // real layout — but fixtures may not model that. Detect at both plausible locations.
  for (const candidate of [
    join(input.userDir, "..", ".claude.json"),
    join(input.userDir, ".claude.json"),
  ]) {
    if (isFile(candidate)) {
      surfaces.push(makeFileSurface("claude-json", candidate, "user", ".claude.json"));
      break;
    }
  }

  // Runtime surfaces — display-only, never written (R2). Still enumerated so the UI can
  // show them; F3 only needs their tier to be correct, not full parsing.
  surfaces.push(...scanAgentMemory(join(input.userDir, "agent-memory"), "user"));

  // --- project scope ---
  if (input.projectDir) {
    const projClaudeDir = join(input.projectDir, ".claude");
    surfaces.push(...scanSkills(join(projClaudeDir, "skills"), "project"));
    surfaces.push(...scanAgents(join(projClaudeDir, "agents"), "project"));
    surfaces.push(...scanCommands(join(projClaudeDir, "commands"), "project"));
    surfaces.push(...scanSettingsFiles(projClaudeDir, "project"));
    surfaces.push(...scanAgentMemory(join(projClaudeDir, "agent-memory"), "project"));
    surfaces.push(...scanAgentMemory(join(projClaudeDir, "agent-memory-local"), "local"));

    const mcpProject = join(input.projectDir, ".mcp.json");
    if (isFile(mcpProject)) {
      surfaces.push(makeFileSurface("mcp-project", mcpProject, "project", ".mcp.json"));
    }

    const worktreeInclude = join(input.projectDir, ".worktreeinclude");
    if (isFile(worktreeInclude)) {
      surfaces.push(
        makeFileSurface("worktree-include", worktreeInclude, "project", ".worktreeinclude"),
      );
    }
  }

  // --- managed / policy (read-only tier) — absent by default (settings.md §1.2/§5.4) ---
  const managedPath = "/Library/Application Support/ClaudeCode/managed-settings.json";
  if (existsSync(managedPath)) {
    surfaces.push(makeFileSurface("managed-settings", managedPath, "managed", "managed-settings.json"));
  }

  return surfaces;
}

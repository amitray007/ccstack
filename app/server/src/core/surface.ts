/**
 * Surface type model — R2: "a RuntimeClaudeWritten surface must have NO write path that can
 * compile." This is enforced here, not by a runtime check: `writeSurfaceFile` is generic over
 * `Tier extends WritableTier`, and `WritableTier` excludes "RuntimeClaudeWritten". A caller
 * holding a `Surface<"RuntimeClaudeWritten">` cannot pass it to `writeSurfaceFile` — TypeScript
 * rejects the call at compile time, before any test or lint has to catch it.
 *
 * Tiers, from surface-inventory.md §2.2b:
 *   - EditableConfig       — ccstack owns the write path (skills, agents, settings, hooks, …)
 *   - ReadOnlyPolicy       — managed/policy config; must render locked, never editable, even
 *                            though it is not Claude-written (an admin writes it, not ccstack)
 *   - RuntimeClaudeWritten — Claude Code itself writes these at runtime (agent memory, auto
 *                            memory, transcripts, ~/.claude.json). ccstack displays, never writes.
 */
export type SurfaceTier = "EditableConfig" | "ReadOnlyPolicy" | "RuntimeClaudeWritten";

/** The only tiers `writeSurfaceFile` will accept — RuntimeClaudeWritten is excluded by type. */
export type WritableTier = Extract<SurfaceTier, "EditableConfig">;

/**
 * SurfaceKind enumerates every surface in surface-inventory.md §1/§2, each pinned to its tier.
 * The tier is part of the kind's definition, not a runtime field the scanner could get wrong
 * for a given kind — see SURFACE_TIER below, which is the single place kind->tier is declared.
 */
export type SurfaceKind =
  | "skill"
  | "agent"
  | "command"
  | "output-style"
  | "statusline"
  | "theme"
  | "keybindings"
  | "lsp-config"
  | "monitor"
  | "worktree-include"
  | "settings"
  | "hooks" // hooks live inside settings.json in this model; kept distinct for UI grouping
  | "mcp-project" // .mcp.json
  | "workflow" // EditableConfig, but JavaScript + next-session effect timing (not live)
  | "managed-settings"
  | "claude-json" // ~/.claude.json — read-only, D3 (not Claude-*written* in the runtime
  //                   sense, but ccstack must never write it either way)
  | "agent-memory"
  | "auto-memory"
  | "transcript"
  | "session-workflow-script";

export const SURFACE_TIER: Record<SurfaceKind, SurfaceTier> = {
  skill: "EditableConfig",
  agent: "EditableConfig",
  command: "EditableConfig",
  "output-style": "EditableConfig",
  statusline: "EditableConfig",
  theme: "EditableConfig",
  keybindings: "EditableConfig",
  "lsp-config": "EditableConfig",
  monitor: "EditableConfig",
  "worktree-include": "EditableConfig",
  settings: "EditableConfig",
  hooks: "EditableConfig",
  "mcp-project": "EditableConfig",
  workflow: "EditableConfig",
  "managed-settings": "ReadOnlyPolicy",
  "claude-json": "ReadOnlyPolicy",
  "agent-memory": "RuntimeClaudeWritten",
  "auto-memory": "RuntimeClaudeWritten",
  transcript: "RuntimeClaudeWritten",
  "session-workflow-script": "RuntimeClaudeWritten",
};

export type ScopeName = "managed" | "user" | "project" | "local" | "plugin" | "added-dir";

/**
 * A discovered surface on disk. Generic over its tier so the type system can distinguish
 * Surface<"EditableConfig"> from Surface<"RuntimeClaudeWritten"> at the call site.
 */
export interface Surface<Tier extends SurfaceTier = SurfaceTier> {
  readonly tier: Tier;
  readonly kind: SurfaceKind;
  /** Absolute path as discovered (may be a symlink — see realPath). */
  readonly path: string;
  /** Absolute path after resolving symlinks. Equal to `path` for non-symlinks. */
  readonly realPath: string;
  readonly isSymlink: boolean;
  readonly scope: ScopeName;
  /** Human identity: skill/agent name, file basename, etc. Meaning varies by kind. */
  readonly identity: string;
}

/** Narrow a Surface to a specific tier, e.g. to hand to writeSurfaceFile. */
export function isWritableSurface(
  s: Surface,
): s is Surface<WritableTier> {
  return s.tier === "EditableConfig";
}

export function isReadOnlySurface(s: Surface): s is Surface<"ReadOnlyPolicy"> {
  return s.tier === "ReadOnlyPolicy";
}

export function isRuntimeSurface(s: Surface): s is Surface<"RuntimeClaudeWritten"> {
  return s.tier === "RuntimeClaudeWritten";
}

/**
 * THE R2 GATE. Only a Surface whose Tier is statically known to extend WritableTier can be
 * passed here. This function does the actual file write in a later unit (W-series); F3 only
 * needs the signature to exist so the compile-error acceptance check has something concrete
 * to point at. Deliberately unimplemented beyond the type contract — no unit before W1 should
 * be writing files.
 */
export declare function writeSurfaceFile<Tier extends WritableTier>(
  surface: Surface<Tier>,
  contents: string,
): Promise<void>;

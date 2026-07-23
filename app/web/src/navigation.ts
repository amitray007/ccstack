export const IMPLEMENTED_SURFACES = [
  "Skills",
  "Plugins",
  "Commands",
  "Agents",
  "Workflows",
  "MCP",
  "LSP",
  "Monitors",
  "Channels",
  "Hooks",
  "Permissions",
  "Memory",
  "Model",
  "Output styles",
  "Statusline",
  "Theme & keys",
  "Settings",
  "Marketplaces",
  "Worktrees",
] as const;

export type ImplementedSurface = typeof IMPLEMENTED_SURFACES[number];

export interface NavigationTarget {
  surface: ImplementedSurface;
  selectionId?: string;
  pluginId?: string;
}

export type NavigationInput = ImplementedSurface | NavigationTarget;

export function isImplementedSurface(value: string): value is ImplementedSurface {
  return (IMPLEMENTED_SURFACES as readonly string[]).includes(value);
}

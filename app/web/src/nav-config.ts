/**
 * Nav grouping — verbatim structure from docs/render-nav.html ("26 surfaces in a 240px rail").
 * Five groups, none larger than five items, grouped by "what you are changing" rather than
 * file format. Counts are wired to real data in a later unit (R1u-R7u); F1 renders the
 * approved static structure only.
 */
export interface NavItem {
  label: string;
  /** Live count, or undefined for surfaces with no meaningful count (e.g. Model, Statusline). */
  count?: number;
  /** True when the surface exists but has zero entries — renders dimmed, not hidden. */
  empty?: boolean;
  /** True for read-only / managed-policy surfaces — renders locked, never editable. */
  locked?: boolean;
}

export interface NavGroup {
  heading: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    heading: "Capabilities",
    items: [
      { label: "Skills" },
      { label: "Plugins" },
      { label: "Commands" },
      { label: "Agents" },
      { label: "Workflows", empty: true },
    ],
  },
  {
    heading: "Connections",
    items: [
      { label: "MCP" },
      { label: "LSP", empty: true },
      { label: "Monitors", empty: true },
      { label: "Channels", empty: true },
    ],
  },
  {
    heading: "Behaviour",
    items: [{ label: "Hooks" }, { label: "Permissions" }, { label: "Memory" }, { label: "Model" }],
  },
  {
    heading: "Appearance",
    items: [
      { label: "Output styles", empty: true },
      { label: "Statusline" },
      { label: "Theme & keys" },
    ],
  },
  {
    heading: "System",
    items: [
      { label: "Settings" },
      { label: "Marketplaces" },
      { label: "Worktrees" },
      { label: "Policy", locked: true },
    ],
  },
];

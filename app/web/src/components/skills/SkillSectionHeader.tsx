import { OverflowMenu } from "./OverflowMenu";
import type { SkillSection } from "../../lib/skill-sections";

/**
 * A collapsible, sticky section header — item 5's "one list, collapsible sticky sections, one
 * per source" (NOT seven bordered tables). `position: sticky` cannot apply to `<thead>`/`<tr>`
 * (panel-and-table-patterns.md §2), so this stickies the HEADER ROW ELEMENT ITSELF (a div, not
 * a table row) with a `top` offset equal to the outer list-header's height, matching the
 * "stick the cells, stack top offsets" guidance and iOS UITableView's push-off-with-the-next
 * model for single-level stickiness.
 *
 * Group headers must NOT be identical (skills-rework-critique.md's honesty requirement):
 * plugin sources get "Disable plugin" (one enabledPlugins write); the personal section gets
 * "Disable all personal skills" phrased as a bulk op, never a toggle — 53 discrete
 * skillOverrides writes is not the same shape of action as one plugin-enablement flip, and
 * rendering them as the same control would lie about that.
 */
export function SkillSectionHeader({
  section,
  collapsed,
  onToggleCollapse,
  onOpenCascadeConfirm,
}: {
  section: SkillSection;
  collapsed: boolean;
  onToggleCollapse: () => void;
  /** Only meaningful for plugin sections — opens the cascade confirm modal (item 6). */
  onOpenCascadeConfirm: () => void;
}) {
  const menuItems = section.isPlugin
    ? [
        {
          key: "disable-plugin",
          label: "Disable plugin…",
          onSelect: onOpenCascadeConfirm,
          destructive: true,
        },
      ]
    : [
        {
          key: "disable-all",
          label: `Disable all ${section.heading.toLowerCase()} skills…`,
          onSelect: onOpenCascadeConfirm,
          destructive: true,
          // Bulk personal-skill disable needs a dry-run diff per the research (W-series) —
          // disabled here since this build has no write path, with the reason explained via
          // the same modal shell rather than a silent no-op.
        },
      ];

  return (
    <div
      role="row"
      aria-expanded={!collapsed}
      className="sticky z-content flex h-8 items-center gap-2 border-b border-border-subtle bg-bg-raised pl-3 pr-2 text-ui"
      style={{ top: 30 }} // 30px = the outer .lhead column-header height (h-[30px] below)
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label={collapsed ? `Expand ${section.heading}` : `Collapse ${section.heading}`}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-text-faint hover:bg-bg-active hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <svg
          width="8"
          height="8"
          viewBox="0 0 8 8"
          fill="none"
          className={`transition-transform duration-150 ${collapsed ? "-rotate-90" : ""}`}
          aria-hidden="true"
        >
          <path d="M1.5 2.5l2.5 3 2.5-3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <span className="font-medium text-text">{section.heading}</span>
      <span className="tabular-nums text-text-faint">{section.items.length}</span>

      <span className="ml-auto" />

      {/* Persistent, not hover-only (WCAG 2.1.1 — hover-only fails outright for keyboard
          users). OverflowMenu's trigger already stays in the DOM/tab-order unconditionally;
          this just doesn't add extra opacity-0-until-hover classes on top of it. */}
      <OverflowMenu items={menuItems} ariaLabel={`${section.heading} section actions`} />
    </div>
  );
}

import { useState } from "react";
import type { SkillSection } from "../../lib/skill-sections";

/**
 * Header for one independent source table. It deliberately scrolls with its own table: pinning
 * multiple source headers would recreate the stacked-bar overlap this layout replaced.
 *
 * The source action is a direct, reversible bulk skill control. It deliberately says
 * Enable/Disable all (not source) because plugin components outside skills are untouched.
 */
export function SkillSectionHeader({
  section,
  collapsed,
  onToggleCollapse,
  allDisabled,
  onSetEnabled,
}: {
  section: SkillSection;
  collapsed: boolean;
  onToggleCollapse: () => void;
  allDisabled: boolean;
  onSetEnabled: (enabled: boolean) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const nextEnabled = allDisabled;
  const label = allDisabled ? "Enable all" : "Disable all";

  return (
    <div
      className={`flex min-h-9 items-center gap-2 bg-bg-raised py-1 pl-3 pr-2 text-ui ${collapsed ? "" : "border-b border-border-subtle"}`}
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        aria-label={collapsed ? `Expand ${section.heading}` : `Collapse ${section.heading}`}
        className="touch-overlay-target group flex h-6 w-6 shrink-0 items-center justify-center active:scale-[0.97] focus-visible:outline-none"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-active group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus">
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
        </span>
      </button>

      <span className="font-medium text-text">{section.heading}</span>
      <span className="tabular-nums text-text-faint">{section.items.length}</span>

      <span className="ml-auto" />
      <button
        type="button"
        disabled={pending}
        aria-label={`${label} ${section.heading} skills`}
        onClick={() => {
          setPending(true);
          void onSetEnabled(nextEnabled)
            .catch(() => {})
            .finally(() => setPending(false));
        }}
        className="touch-control h-7 shrink-0 rounded-control border border-border px-2.5 text-xs font-medium text-text-muted hover:border-border-strong hover:bg-bg-active hover:text-text active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
      >
        {pending ? "Applying…" : label}
      </button>
    </div>
  );
}

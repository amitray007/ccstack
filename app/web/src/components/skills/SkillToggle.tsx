import type { SkillOverrideState } from "../../lib/skills-api";
import { isSkillOverrideEnabled } from "../../lib/skill-state";

/**
 * Binary enable/disable control for skillOverrides. `name-only` and `user-invocable-only` are
 * still enabled states—the state icon/popover explains their narrower visibility—so only `off`
 * renders the switch disabled. This keeps the high-frequency control unambiguous.
 *
 * W2: clicking the switch itself does the binary on<->off toggle (D1 — `space`'s own action,
 * also reachable by mouse here); the two intermediate states stay row-menu/panel-only, per D1's
 * "no ambiguity on high-frequency keyboard actions" rule (a click-cycle through 4 states would
 * make the common case, "turn it off", take up to 3 clicks). `onToggle` is omitted (or the
 * control is plugin-inert) for read-only rendering contexts (e.g. the per-scope shadowed rows
 * in the detail panel, which show OTHER tiers' values, not the live one this row controls).
 */
export function SkillToggle({
  state,
  inertReason,
  onToggle,
  tabIndex,
}: {
  state: SkillOverrideState | undefined;
  /** When set, the toggle is inert (plugin skill, or a non-interactive per-scope display row)
   * — shown as a title/tooltip, not a real interactive control. */
  inertReason?: string;
  /** Omit to render inert (e.g. the detail panel's per-scope rows, which display but don't
   * directly control a specific tier's value). */
  onToggle?: () => void;
  tabIndex?: number;
}) {
  const isEnabled = isSkillOverrideEnabled(state);

  const interactive = onToggle !== undefined && !inertReason;
  const title = inertReason ?? (isEnabled ? "Disable" : "Enable");

  return (
    <button
      type="button"
      tabIndex={tabIndex}
      disabled={!interactive}
      aria-disabled={!interactive}
      aria-pressed={isEnabled}
      title={title}
      onClick={
        interactive
          ? (e) => {
              e.stopPropagation(); // don't also trigger the row's onSelect (opens the panel)
              onToggle!();
            }
          : undefined
      }
      className={[
        "touch-icon-target group flex h-4 w-7 shrink-0 items-center justify-center",
        interactive ? "cursor-pointer" : "cursor-not-allowed",
        "focus-visible:outline-none",
      ].join(" ")}
    >
      <span
        className={[
          "relative block h-4 w-7 shrink-0 rounded-full transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-focus",
          isEnabled ? "bg-text" : "bg-border-strong",
        ].join(" ")}
      >
        <span
          className={[
            "absolute left-0.5 top-0.5 h-3 w-3 rounded-full transition-transform duration-150",
            isEnabled ? "translate-x-3 bg-bg-app" : "bg-text-muted",
          ].join(" ")}
        />
      </span>
    </button>
  );
}

import type { SkillOverrideState } from "../../lib/skills-api";

/**
 * The skillOverrides 4-state switch — D1 + render-skill-toggle.html. "on"/"off" render
 * identically to the approved binary switch; "name-only"/"user-invocable-only" render as
 * the same component with the knob at mid-track and a dimmed (--text-faint) track colour —
 * NOT a new component, no new hue, per D1's "one component, no new token" constraint.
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
}: {
  state: SkillOverrideState | undefined;
  /** When set, the toggle is inert (plugin skill, or a non-interactive per-scope display row)
   * — shown as a title/tooltip, not a real interactive control. */
  inertReason?: string;
  /** Omit to render inert (e.g. the detail panel's per-scope rows, which display but don't
   * directly control a specific tier's value). */
  onToggle?: () => void;
}) {
  const isOn = state === "on" || state === undefined;
  const isOff = state === "off";
  const isPartial = state === "name-only" || state === "user-invocable-only";

  const interactive = onToggle !== undefined && !inertReason;
  const title = inertReason ?? (isOff ? "Enable" : "Disable");

  return (
    <button
      type="button"
      disabled={!interactive}
      aria-disabled={!interactive}
      aria-pressed={!isOff}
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
        "relative h-4 w-7 shrink-0 rounded-full transition-colors duration-150",
        interactive ? "cursor-pointer" : "cursor-not-allowed",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
        isOff ? "bg-border-strong" : isPartial ? "bg-text-faint" : "bg-text",
      ].join(" ")}
    >
      <span
        className={[
          "absolute top-0.5 left-0.5 h-3 w-3 rounded-full transition-transform duration-150",
          isOn ? "translate-x-3 bg-bg-app" : isPartial ? "translate-x-1.5 bg-bg-app" : "bg-text-muted",
        ].join(" ")}
      />
    </button>
  );
}

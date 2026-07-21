import type { SkillOverrideState } from "../../lib/skills-api";

/**
 * The skillOverrides 4-state switch — D1 + render-skill-toggle.html. "on"/"off" render
 * identically to the approved binary switch; "name-only"/"user-invocable-only" render as
 * the same component with the knob at mid-track and a dimmed (--text-faint) track colour —
 * NOT a new component, no new hue, per D1's "one component, no new token" constraint.
 *
 * R1u is READ-ONLY: this control is never wired to a mutation here (that is W2). It always
 * renders `disabled` with `aria-disabled` and a `title` explaining why, per the unit brief
 * ("wire it to nothing or a disabled state, and say so in the UI if that reads as broken").
 */
export function SkillToggle({
  state,
  inertReason,
}: {
  state: SkillOverrideState | undefined;
  /** When set, the toggle is inert (plugin skill) — shown as a title/tooltip, not a real
   * interactive control. undefined means "this build hasn't wired writes yet" (also inert,
   * but for every skill, not just plugin ones — R1u's whole-unit constraint). */
  inertReason?: string;
}) {
  const isOn = state === "on" || state === undefined;
  const isOff = state === "off";
  const isPartial = state === "name-only" || state === "user-invocable-only";

  const title = inertReason ?? "Toggling ships in a later unit (W2) — this screen is read-only.";

  return (
    <button
      type="button"
      disabled
      aria-disabled="true"
      title={title}
      className={[
        "relative h-4 w-7 shrink-0 rounded-full transition-colors duration-150 disabled:cursor-not-allowed",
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

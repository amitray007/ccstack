import type { SkillListItem, SkillOverrideState } from "./skills-api";
import { tierScopeLabel } from "./skills-api";

export type SkillStateIcon = "check" | "tag" | "user" | "disabled" | "plugin";

export interface SkillStatePresentation {
  label: string;
  rawState: SkillOverrideState | "plugin-managed";
  icon: SkillStateIcon;
  summary: string;
  claudeListing: string;
  slashMenu: string;
  provenance: string;
}

/**
 * The row switch is deliberately binary: every state except `off` leaves the skill available
 * somewhere, so it renders enabled. The state icon/popover carries the finer visibility detail.
 */
export function isSkillOverrideEnabled(state: SkillOverrideState | undefined): boolean {
  return state !== "off";
}

/**
 * User-facing copy for the verified skillOverrides truth table in docs/formats/skills.md §9.1.
 * Frontmatter constraints are shown separately by the popover because they are a second input,
 * not silently folded into claims about the override value itself.
 */
export function skillStatePresentation(item: SkillListItem): SkillStatePresentation {
  if (item.isPluginSkill && !item.override) {
    const pluginName = item.source.kind === "plugin" ? item.source.pluginName : "its plugin";
    return {
      label: "Plugin default",
      rawState: "plugin-managed",
      icon: "plugin",
      summary: `Provided by ${pluginName}. Changing this skill creates a reversible ccstack-managed user copy so Claude's native skillOverrides can control it.`,
      claudeListing: item.frontmatter.disableModelInvocation
        ? "Hidden by frontmatter"
        : "Name and description",
      slashMenu: item.frontmatter.userInvocable ? "Shown" : "Hidden by frontmatter",
      provenance: `Plugin ${pluginName}`,
    };
  }

  const state = item.override?.state ?? "on";
  const provenance = item.isPluginSkill && item.pluginControl?.kind === "managed-shadow"
    ? "ccstack-managed plugin copy"
    : item.isPluginSkill && item.pluginControl?.kind === "user-shadow"
      ? "Existing personal override"
      : item.override?.winningSource
        ? `Set by ${tierScopeLabel(item.override.winningSource)}`
        : "Default — no override set";

  switch (state) {
    case "name-only":
      return {
        label: "Name only",
        rawState: state,
        icon: "tag",
        summary:
          "Claude sees this skill's name without its description. It remains available from the / menu.",
        claudeListing: "Name only",
        slashMenu: "Shown",
        provenance,
      };
    case "user-invocable-only":
      return {
        label: "User invocable only",
        rawState: state,
        icon: "user",
        summary:
          "Hidden from Claude's automatic skill list, but still available for you to invoke from the / menu.",
        claudeListing: "Hidden",
        slashMenu: "Shown",
        provenance,
      };
    case "off":
      return {
        label: "Disabled",
        rawState: state,
        icon: "disabled",
        summary: "Hidden from Claude and from the / menu.",
        claudeListing: "Hidden",
        slashMenu: "Hidden",
        provenance,
      };
    case "on":
      return {
        label: item.override?.winningSource ? "Enabled" : "Enabled by default",
        rawState: state,
        icon: "check",
        summary:
          "Claude sees this skill's name and description, and you can invoke it from the / menu.",
        claudeListing: "Name and description",
        slashMenu: "Shown",
        provenance,
      };
  }
}

import type { SkillListItem } from "./skills-api";
import { sourceGroupKey, sourceLabel } from "./skills-api";

/**
 * Source sections own grouping, ordering, and collapse defaults. SkillsScreen renders each
 * section as its own compact table so source-level actions and boundaries remain independent;
 * this module stays presentation-agnostic and only supplies the stable section model.
 */
export interface SkillSection {
  key: string;
  /** Display label for this skill source. Header bulk actions always mean its skills only;
   * whole-plugin enablement is deliberately kept out of this presentation model. */
  heading: string;
  isPlugin: boolean;
  pluginName?: string;
  items: SkillListItem[];
  /** 1-item groups collapse by default (panel-and-table-patterns.md §2); everything else
   * starts expanded. This is a DEFAULT — the screen still lets the user toggle it. */
  defaultCollapsed: boolean;
}

/** Sort sections largest-first, personal first regardless of size (it's the user's own,
 * always relevant), matching how the reference corpus reads top to bottom in the research doc
 * (personal 53, marketing-skills 45, compound-engineering 39, impeccable 21, superpowers 14,
 * then the two 1-skill sources). */
export function buildSkillSections(skills: SkillListItem[]): SkillSection[] {
  const groups = new Map<string, SkillListItem[]>();
  for (const item of skills) {
    const key = sourceGroupKey(item.source);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }

  const sections: SkillSection[] = [];
  for (const [key, items] of groups) {
    const first = items[0]!;
    const isPersonal = first.source.kind === "personal";
    const isPlugin = first.source.kind === "plugin";
    const heading = isPersonal
      ? "Personal"
      : first.source.kind === "project"
        ? first.source.label
        : sourceLabel(first.source);

    sections.push({
      key,
      heading,
      isPlugin,
      pluginName: isPlugin ? sourceLabel(first.source) : undefined,
      items,
      defaultCollapsed: items.length === 1,
    });
  }

  sections.sort((a, b) => {
    // Personal always first — it's the user's own skills, always the primary editing target.
    if (a.key === "personal") return -1;
    if (b.key === "personal") return 1;
    return b.items.length - a.items.length;
  });

  return sections;
}

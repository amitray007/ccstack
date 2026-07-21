import type { SkillListItem } from "./skills-api";
import { sourceGroupKey, sourceLabel } from "./skills-api";

/**
 * Source sections — item 5 of the unit brief. "One list, collapsible sticky sections, one per
 * source" (panel-and-table-patterns.md §2), NOT seven bordered tables — seven tables fragment
 * the single left edge design-guidelines.md calls "the #1 amateur tell". This module owns the
 * grouping + ordering + collapse-default decision; the section list still renders as ONE
 * `.list` container in SkillsScreen.tsx, not seven.
 */
export interface SkillSection {
  key: string;
  /** "Disable plugin" for plugin sources (one enabledPlugins write) vs "Disable all personal
   * skills" for personal (53 discrete skillOverrides writes) — group headers must NOT be
   * identical, per the critique's honesty requirement: identical toggles would paper over the
   * enabledPlugins/skillOverrides asymmetry that is the actual difference between these rows. */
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

import { useMemo, useState } from "react";
import { useSkills } from "../../hooks/useSkills";
import { SkillRow } from "./SkillRow";
import { SkillDetailPanel } from "./SkillDetailPanel";

/**
 * The Skills screen — render-skills.html is the full-frame visual ground truth: page header
 * (title, count, search, primary action) → effect-status note → bordered list with a header
 * row → 36px rows. The 400px detail panel lives in App.tsx's grid column 3, not nested here,
 * so the list and panel share one grid rather than the panel floating over the list.
 */
export function SkillsScreen({
  onSelectionChange,
}: {
  /** Lets App.tsx know whether to render the third grid column. */
  onSelectionChange: (hasSelection: boolean) => void;
}) {
  const { data: skills, isLoading, isError } = useSkills();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    if (!skills) return [];
    const q = query.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.invocationName.toLowerCase().includes(q) ||
        (s.frontmatter.description ?? "").toLowerCase().includes(q),
    );
  }, [skills, query]);

  const selected = filtered.find((s) => s.surface.path === selectedId) ?? null;

  function select(path: string) {
    const next = selectedId === path ? null : path;
    setSelectedId(next);
    onSelectionChange(next !== null);
  }

  /*
   * "N · M enabled" is only informative when M can actually differ from N. Plugin skills
   * carry override: null (skillOverrides cannot reach them — skills.md §9.1), so counting
   * them as "enabled" made the header read "174 · 174 enabled" on this machine: technically
   * true, and useless. Split the two populations instead, which is also the honest framing —
   * only personal/project skills are governed by skillOverrides at all.
   */
  const all = skills ?? [];
  const governed = all.filter((s) => !s.isPluginSkill);
  const enabledCount = governed.filter((s) => s.override?.state !== "off").length;
  const pluginCount = all.length - governed.length;

  return (
    <>
      <main className="col-start-2 row-start-1 overflow-y-auto px-8 pb-6 pt-5">
        <div className="mb-1 flex items-center gap-3">
          <h1 className="text-page font-semibold tracking-tight text-text">Skills</h1>
          {skills ? (
            <span className="mt-0.5 tabular-nums text-text-faint">
              {all.length}
              {governed.length > 0 ? ` · ${enabledCount}/${governed.length} enabled` : ""}
              {pluginCount > 0 ? ` · ${pluginCount} from plugins` : ""}
            </span>
          ) : null}
          <div className="flex-1" />
          <div className="flex h-8 w-[260px] items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
            <input
              type="text"
              placeholder="Search skills…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none"
            />
            <kbd className="ml-auto rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">
              /
            </kbd>
          </div>
          <button
            type="button"
            disabled
            title="Creating a new skill ships in a later unit — this screen is read-only."
            className="flex h-8 cursor-not-allowed items-center rounded-control bg-primary px-3 text-ui font-medium text-primary-fg opacity-60"
          >
            New skill
          </button>
        </div>

        {/* One line, like `.effectnote` in the reference. The previous three-sentence version
            explained the mechanism AND the build state AND pointed at the footer; the grammar
            was also wrong ("changes applies"). Effect status is a glance, not a paragraph. */}
        <p className="mb-4 mt-0.5 text-xs text-text-faint">
          Changes <b className="font-medium text-text">apply live</b> — settings files are
          watched, no <span className="font-mono">/reload-plugins</span> needed
          <span className="text-text-faint"> · toggling arrives in a later unit</span>
        </p>

        {isLoading ? (
          <div className="rounded-panel border border-border-subtle bg-bg-raised p-8 text-center text-text-faint">
            Loading skills…
          </div>
        ) : isError ? (
          <div className="rounded-panel border border-border-subtle bg-bg-raised p-8 text-center text-danger">
            Could not load skills.
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState hasQuery={query.trim().length > 0} totalCount={skills?.length ?? 0} />
        ) : (
          <div className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
            <div className="grid h-[30px] grid-cols-[44px_1fr_168px_180px_32px] items-center border-b border-border-subtle pl-3 pr-2 text-xs text-text-faint">
              <span />
              <span>Name</span>
              <span>Source</span>
              <span>State</span>
              <span />
            </div>
            {filtered.map((item) => (
              <SkillRow
                key={item.surface.path}
                item={item}
                selected={selected?.surface.path === item.surface.path}
                onSelect={() => select(item.surface.path)}
              />
            ))}
          </div>
        )}
      </main>

      {selected ? <SkillDetailPanel item={selected} onClose={() => select(selected.surface.path)} /> : null}
    </>
  );
}

/** Cross-cutting acceptance rule (plan.md §2): an empty surface renders as "supported,
 * nothing here yet" with a create affordance — never a blank panel. */
function EmptyState({ hasQuery, totalCount }: { hasQuery: boolean; totalCount: number }) {
  if (hasQuery) {
    return (
      <div className="rounded-panel border border-border-subtle bg-bg-raised p-8 text-center text-text-faint">
        No skills match your search.
      </div>
    );
  }
  if (totalCount > 0) {
    // Shouldn't normally reach here (would mean every skill was filtered without a query),
    // but keep an honest fallback rather than showing nothing.
    return (
      <div className="rounded-panel border border-border-subtle bg-bg-raised p-8 text-center text-text-faint">
        No skills to show.
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3 rounded-panel border border-border-subtle bg-bg-raised px-8 py-12 text-center">
      <p className="text-body text-text-muted">Skills are supported — nothing here yet.</p>
      <p className="max-w-[420px] text-xs text-text-faint">
        Create a <span className="font-mono">SKILL.md</span> under{" "}
        <span className="font-mono">~/.claude/skills/&lt;name&gt;/</span> and it will show up
        here automatically.
      </p>
      <button
        type="button"
        disabled
        title="Creating a new skill ships in a later unit — this screen is read-only."
        className="mt-1 flex h-8 cursor-not-allowed items-center rounded-control bg-primary px-3 text-ui font-medium text-primary-fg opacity-60"
      >
        New skill
      </button>
    </div>
  );
}

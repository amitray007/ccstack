import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSkills } from "../../hooks/useSkills";
import { useSkillsKeyboard } from "../../hooks/useSkillsKeyboard";
import { useSkillOverrideToggle } from "../../hooks/useSkillOverrideToggle";
import { useSkillSourceDisable } from "../../hooks/useSkillSourceDisable";
import { buildSkillSections } from "../../lib/skill-sections";
import type { SkillSection } from "../../lib/skill-sections";
import { SkillRow } from "./SkillRow";
import { SkillSectionHeader } from "./SkillSectionHeader";
import { SkillDetailPanel } from "./SkillDetailPanel";
import { NewSkillModal } from "./NewSkillModal";
import type { UndoToastState } from "./UndoToast";
import type { SkillListItem } from "../../lib/skills-api";
import { rovingSkillPath } from "../../lib/skill-row-focus";
import { isSkillOverrideEnabled } from "../../lib/skill-state";
import { ScopeSelector } from "../ScopeSelector";
import { CompactNav } from "../Nav";

/**
 * The Skills screen — render-skills.html is the full-frame visual ground truth: page header
 * (title, count, search, primary action) → effect-status note → bordered list with a header
 * row → 36px rows. The 400px detail panel lives in App.tsx's grid column 3, not nested here,
 * so the list and panel share one grid rather than the panel floating over the list.
 *
 * Source sections render as independent tables while keyboard traversal remains one continuous
 * sequence across them. Source and row state controls are immediate and undoable.
 */
export function SkillsScreen({
  onSelectionChange,
  onToastRequest,
  panelCollapsed = false,
  onNavigate,
  requestedSelectionId,
  requestedPluginId,
}: {
  /** Lets App.tsx know whether to render the third grid column. */
  onSelectionChange: (hasSelection: boolean) => void;
  /** Undo toast for a real skillOverrides write (W2), or a plain explanation toast for the
   * plugin-skill "not reachable by skillOverrides" case — same lightweight shell either way,
   * since a keyboard "space" press deserves an immediate, low-ceremony response. */
  onToastRequest: (toast: UndoToastState | null) => void;
  /** ⌘\ toggles this in App.tsx (item 4) — collapsing hides the panel WITHOUT clearing the
   * selection, so re-expanding restores the same row's panel rather than losing context. */
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
  requestedSelectionId?: string;
  requestedPluginId?: string;
}) {
  const { data: skills, isLoading, isError } = useSkills(requestedPluginId);
  const { toggleOnOff, setState } = useSkillOverrideToggle(onToastRequest);
  const { setSourceEnabled } = useSkillSourceDisable(onToastRequest);
  const [selectedId, setSelectedId] = useState<string | null>(requestedSelectionId ?? null);
  const [query, setQuery] = useState("");
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string> | null>(null);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [newSkillOpen, setNewSkillOpen] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  // W5's unsaved-changes guard on navigate (not just close) — the editor panel calls
  // setEditorDirty as its own dirty state changes; `select()` below consults the ref (never
  // state, so reading it never triggers or waits for a re-render) before switching skills, so
  // j/k + Enter, a row click, or Esc-with-nothing-open-elsewhere-selected all get the same
  // confirm as the panel's own Close button.
  const editorDirtyRef = useRef(false);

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

  const sections = useMemo(() => buildSkillSections(filtered), [filtered]);

  // Search flattens across sections (unit brief, item 5): while a query is active, every
  // section that still has matches renders expanded regardless of its collapsed state, so
  // search never hides a match inside a collapsed group.
  const isSearching = query.trim().length > 0;

  const isCollapsed = useCallback(
    (section: SkillSection) => {
      if (isSearching) return false;
      if (collapsedKeys === null) return section.defaultCollapsed; // not yet touched by the user
      return collapsedKeys.has(section.key);
    },
    [collapsedKeys, isSearching],
  );

  function toggleCollapse(section: SkillSection) {
    setCollapsedKeys((prev) => {
      const base = prev ?? new Set(sections.filter((s) => s.defaultCollapsed).map((s) => s.key));
      const next = new Set(base);
      if (next.has(section.key)) next.delete(section.key);
      else next.add(section.key);
      return next;
    });
  }

  // Flattened list of VISIBLE rows, in display order — this is what j/k traverses. Because it
  // walks past collapsed sections without including their rows, focus naturally skips them;
  // because it's recomputed from `sections` + `isCollapsed`, it stays correct across filtering.
  const visibleRows = useMemo(() => {
    const out: SkillListItem[] = [];
    for (const section of sections) {
      if (isCollapsed(section)) continue;
      out.push(...section.items);
    }
    return out;
  }, [sections, isCollapsed]);

  // Keep exactly one visible row in the natural Tab order. Before j/k has run (or when the
  // focused row disappears after filtering/collapse), the first visible row is the fallback.
  const rovingPath = rovingSkillPath(
    focusedPath,
    visibleRows.map((row) => row.surface.path),
  );

  const selected = filtered.find((s) => s.surface.path === selectedId) ?? null;

  const select = useCallback(
    (path: string | null) => {
      // The unsaved-changes guard: if the currently-open editor has unapplied edits, switching
      // away (to a different row, or closing via Escape) would silently discard them. Ask
      // first, same wording/pattern as SkillEditorPanel's own Close-button guard. Only checked
      // when actually navigating AWAY from an open panel — selecting the SAME path again (which
      // `select` treats as a close, `prev === path`) still goes through this, which is correct:
      // that path also discards the pending edit.
      if (editorDirtyRef.current && selectedId !== null) {
        const ok = window.confirm(
          "You have unsaved changes. Switch anyway? (Esc inside the editor reverts them.)",
        );
        if (!ok) return;
        editorDirtyRef.current = false;
      }
      // Compute `next` OUTSIDE the setState updater. Calling onSelectionChange (the parent's
      // own setState) from inside setSelectedId's updater function is a
      // "Cannot update a component while rendering a different component" violation — React
      // invokes updater functions during the render phase (and may invoke them more than once
      // under strict/concurrent semantics), so a nested setState there fires during someone
      // else's render, not as an event-handler side effect.
      setSelectedId((prev) => {
        const next = prev === path ? null : path;
        return next;
      });
    },
    [selectedId],
  );

  // Keep the parent informed of selection state as an effect, not inline in the updater above
  // — this is the correct place for a "tell the parent" side effect derived from our own state.
  useEffect(() => {
    onSelectionChange(selectedId !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  function focusRowAt(index: number) {
    const row = visibleRows[index];
    if (!row) return;
    setFocusedPath(row.surface.path);
    rowRefs.current.get(row.surface.path)?.focus();
  }

  useSkillsKeyboard({
    onNext: (domFocusedPath) => {
      const idx = visibleRows.findIndex((r) => r.surface.path === domFocusedPath);
      focusRowAt(idx < 0 ? 0 : Math.min(idx + 1, visibleRows.length - 1));
    },
    onPrev: (domFocusedPath) => {
      const idx = visibleRows.findIndex((r) => r.surface.path === domFocusedPath);
      focusRowAt(idx < 0 ? 0 : Math.max(idx - 1, 0));
    },
    onOpen: (domFocusedPath) => {
      if (domFocusedPath) select(domFocusedPath);
    },
    onEscape: () => {
      if (selectedId) {
        const prevFocused = selectedId;
        select(null);
        // Return focus to the row that was open, per the acceptance check's round-trip.
        requestAnimationFrame(() => rowRefs.current.get(prevFocused)?.focus());
      }
    },
    onToggle: (domFocusedPath) => {
      const row = visibleRows.find((r) => r.surface.path === domFocusedPath);
      if (!row) return;
      // space: the real write (W2). D1: binary on<->off; the two intermediate states
      // (name-only/user-invocable-only) are reachable only from the row menu/panel, never here.
      void toggleOnOff(row);
    },
    onFocusSearch: () => searchRef.current?.focus(),
    isSearchFocused: () => document.activeElement === searchRef.current,
  });

  // Keep the summary exception-focused: repeating "N enabled" beside "N total" adds no
  // information. Once any row is off, show only that disabled delta.
  const all = useMemo(() => skills ?? [], [skills]);
  const enabledCount = all.filter((s) => isSkillOverrideEnabled(s.override?.state)).length;
  const pluginCount = all.filter((s) => s.isPluginSkill).length;
  const allSections = useMemo(() => buildSkillSections(all), [all]);

  return (
    <>
      <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
        <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <CompactNav activeLabel="Skills" counts={{ Skills: all.length }} onSelect={onNavigate} />
            <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Skills</h1>
            {skills ? (
              <span className="mt-0.5 min-w-0 whitespace-nowrap text-ui tabular-nums text-text-faint">
                {all.length} total
                <span className="skills-summary-detail">
                  {enabledCount === all.length ? "" : ` · ${all.length - enabledCount} disabled`}
                  {pluginCount > 0 ? ` · ${pluginCount} plugin-provided` : ""}
                </span>
              </span>
            ) : null}
          </div>
          <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-3">
            <div className="min-[1100px]:hidden">
              <ScopeSelector compact />
            </div>
            <div className="skills-search touch-control flex h-8 w-[260px] min-w-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
              <input
                ref={searchRef}
                type="text"
                placeholder="Search skills…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.currentTarget.blur();
                  }
                }}
                className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none"
              />
              <kbd className="ml-auto rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">
                /
              </kbd>
            </div>
            <button
              type="button"
              onClick={() => setNewSkillOpen(true)}
              className="touch-control flex h-8 shrink-0 items-center whitespace-nowrap rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90 active:scale-[0.97]"
            >
              New skill
            </button>
          </div>
        </div>

        {/* One line, like `.effectnote` in the reference. */}
        <p className="mb-4 mt-0.5 text-xs text-text-faint">
          Skill state changes, including bulk source controls,{" "}
          <b className="font-medium text-text">apply live</b>.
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
          <EmptyState
            hasQuery={query.trim().length > 0}
            totalCount={skills?.length ?? 0}
            onNewSkill={() => setNewSkillOpen(true)}
          />
        ) : (
          <div className="space-y-4" aria-label="Skill sources">
            {sections.map((section) => {
              const collapsed = isCollapsed(section);
              // Search only changes what is visible. Bulk state always targets the complete
              // source and the button label reflects that source's complete effective state.
              const completeSection =
                allSections.find((candidate) => candidate.key === section.key) ?? section;
              const allDisabled = completeSection.items.every(
                (item) => !isSkillOverrideEnabled(item.override?.state),
              );
              return (
                <section
                  key={section.key}
                  aria-label={`${section.heading} skills`}
                  data-skill-section={section.key}
                  className="overflow-clip rounded-panel border border-border-subtle bg-bg-raised"
                >
                  <SkillSectionHeader
                    section={section}
                    collapsed={collapsed}
                    onToggleCollapse={() => toggleCollapse(section)}
                    allDisabled={allDisabled}
                    onSetEnabled={(enabled) => setSourceEnabled(completeSection, enabled)}
                  />
                  {collapsed ? null : (
                    <>
                      <div
                        aria-hidden="true"
                        className="skill-grid grid min-h-[30px] items-center border-b border-border-subtle bg-bg-app/30 py-1 pl-3 pr-2 text-xs text-text-faint"
                      >
                        <span />
                        <span>Name</span>
                        <span className="text-center">State</span>
                        <span />
                      </div>
                      <div role="list" aria-label={`${section.heading} skills`}>
                        {section.items.map((item) => (
                          <SkillRow
                            key={item.surface.path}
                            item={item}
                            selected={selected?.surface.path === item.surface.path}
                            focused={rovingPath === item.surface.path}
                            onSelect={() => {
                              setFocusedPath(item.surface.path);
                              select(item.surface.path);
                            }}
                            onFocus={() => setFocusedPath(item.surface.path)}
                            onToggleOnOff={() => void toggleOnOff(item)}
                            onSetState={(state) => void setState(item, state)}
                            rowRef={(el) => {
                              if (el) rowRefs.current.set(item.surface.path, el);
                              else rowRefs.current.delete(item.surface.path);
                            }}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>

      {selected && !panelCollapsed ? (
        <SkillDetailPanel
          item={selected}
          onOwnedCopyApplied={(path) => {
            setSelectedId(path);
            setFocusedPath(path);
          }}
          onDirtyChange={(dirty) => {
            editorDirtyRef.current = dirty;
          }}
          onClose={() => {
            const prevPath = selected.surface.path;
            select(null);
            requestAnimationFrame(() => rowRefs.current.get(prevPath)?.focus());
          }}
        />
      ) : null}

      <NewSkillModal open={newSkillOpen} onClose={() => setNewSkillOpen(false)} />
    </>
  );
}

/** Cross-cutting acceptance rule (plan.md §2): an empty surface renders as "supported,
 * nothing here yet" with a create affordance — never a blank panel. */
function EmptyState({
  hasQuery,
  totalCount,
  onNewSkill,
}: {
  hasQuery: boolean;
  totalCount: number;
  onNewSkill: () => void;
}) {
  if (hasQuery) {
    return (
      <div className="rounded-panel border border-border-subtle bg-bg-raised p-8 text-center text-text-faint">
        No skills match your search.
      </div>
    );
  }
  if (totalCount > 0) {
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
        Create a <span className="font-mono">SKILL.md</span> in the active scope and it will show up here automatically.
      </p>
      <button
        type="button"
        onClick={onNewSkill}
        className="touch-control mt-1 flex h-8 items-center rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90 active:scale-[0.97]"
      >
        New skill
      </button>
    </div>
  );
}

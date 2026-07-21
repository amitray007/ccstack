import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSkills } from "../../hooks/useSkills";
import { useSkillsKeyboard } from "../../hooks/useSkillsKeyboard";
import { useSkillOverrideToggle } from "../../hooks/useSkillOverrideToggle";
import { buildSkillSections } from "../../lib/skill-sections";
import type { SkillSection } from "../../lib/skill-sections";
import { SkillRow } from "./SkillRow";
import { SkillSectionHeader } from "./SkillSectionHeader";
import { SkillDetailPanel } from "./SkillDetailPanel";
import { CascadeConfirmModal, type CascadeConfirmData } from "./CascadeConfirmModal";
import { NewSkillModal } from "./NewSkillModal";
import type { UndoToastState } from "./UndoToast";
import type { SkillListItem } from "../../lib/skills-api";

/**
 * The Skills screen — render-skills.html is the full-frame visual ground truth: page header
 * (title, count, search, primary action) → effect-status note → bordered list with a header
 * row → 36px rows. The 400px detail panel lives in App.tsx's grid column 3, not nested here,
 * so the list and panel share one grid rather than the panel floating over the list.
 *
 * R1u-b adds: source sections (item 5), the keyboard layer (item 2), and wires the cascade
 * confirm modal + undo toast shells (item 6) — all read-only, per the unit's scope boundary.
 */
export function SkillsScreen({
  onSelectionChange,
  onToastRequest,
  panelCollapsed = false,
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
}) {
  const { data: skills, isLoading, isError } = useSkills();
  const { toggleOnOff, setState } = useSkillOverrideToggle(onToastRequest);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string> | null>(null);
  const [cascadeConfirm, setCascadeConfirm] = useState<CascadeConfirmData | null>(null);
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
    onNext: () => {
      const idx = visibleRows.findIndex((r) => r.surface.path === focusedPath);
      focusRowAt(idx < 0 ? 0 : Math.min(idx + 1, visibleRows.length - 1));
    },
    onPrev: () => {
      const idx = visibleRows.findIndex((r) => r.surface.path === focusedPath);
      focusRowAt(idx < 0 ? 0 : Math.max(idx - 1, 0));
    },
    onOpen: () => {
      if (focusedPath) select(focusedPath);
    },
    onEscape: () => {
      if (selectedId) {
        const prevFocused = selectedId;
        select(null);
        // Return focus to the row that was open, per the acceptance check's round-trip.
        requestAnimationFrame(() => rowRefs.current.get(prevFocused)?.focus());
      }
    },
    onToggle: () => {
      const row = visibleRows.find((r) => r.surface.path === focusedPath);
      if (!row) return;
      if (row.isPluginSkill) {
        onToastRequest({
          message: "skillOverrides does not reach plugin skills — disable via /plugin instead.",
          onUndo: () => {},
        });
        return;
      }
      // space: the real write (W2). D1: binary on<->off; the two intermediate states
      // (name-only/user-invocable-only) are reachable only from the row menu/panel, never here.
      void toggleOnOff(row);
    },
    onFocusSearch: () => searchRef.current?.focus(),
    isSearchFocused: () => document.activeElement === searchRef.current,
  });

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
            className="flex h-8 items-center rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90"
          >
            New skill
          </button>
        </div>

        {/* One line, like `.effectnote` in the reference. */}
        <p className="mb-4 mt-0.5 text-xs text-text-faint">
          Changes <b className="font-medium text-text">apply live</b> — settings files are
          watched, no <span className="font-mono">/reload-plugins</span> needed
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
          <div role="grid" aria-label="Skills" className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
            <div
              role="row"
              className="sticky top-0 z-content grid h-[30px] grid-cols-[44px_1fr_168px_180px_32px] items-center border-b border-border-subtle bg-bg-raised pl-3 pr-2 text-xs text-text-faint"
            >
              <span />
              <span>Name</span>
              <span>Source</span>
              <span>State</span>
              <span />
            </div>

            {sections.map((section) => {
              const collapsed = isCollapsed(section);
              return (
                <div key={section.key}>
                  <SkillSectionHeader
                    section={section}
                    collapsed={collapsed}
                    onToggleCollapse={() => toggleCollapse(section)}
                    onOpenCascadeConfirm={() =>
                      setCascadeConfirm(cascadeDataFor(section))
                    }
                  />
                  {collapsed
                    ? null
                    : section.items.map((item) => (
                        <SkillRow
                          key={item.surface.path}
                          item={item}
                          selected={selected?.surface.path === item.surface.path}
                          focused={focusedPath === item.surface.path}
                          onSelect={() => {
                            setFocusedPath(item.surface.path);
                            select(item.surface.path);
                          }}
                          onRequestToggleExplanation={(reason) =>
                            onToastRequest({ message: reason, onUndo: () => {} })
                          }
                          onToggleOnOff={() => void toggleOnOff(item)}
                          onSetState={(state) => void setState(item, state)}
                          rowRef={(el) => {
                            if (el) rowRefs.current.set(item.surface.path, el);
                            else rowRefs.current.delete(item.surface.path);
                          }}
                        />
                      ))}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {selected && !panelCollapsed ? (
        <SkillDetailPanel
          item={selected}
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

      <CascadeConfirmModal data={cascadeConfirm} onClose={() => setCascadeConfirm(null)} />
      <NewSkillModal open={newSkillOpen} onClose={() => setNewSkillOpen(false)} />
    </>
  );
}

/** Cascade data for the confirm modal — two DIFFERENT shapes (CascadeConfirmData is a
 * discriminated union), not one generic object, per the honesty requirement: a personal-skills
 * section is not a plugin, and must not get plugin copy ("this plugin also provides…") or the
 * "Disable plugin" button label. The real agent/hook/MCP counts per plugin come from a
 * cross-surface read (agents.md / hooks.md / mcp.md scanners) that R1u-b does not build; this
 * unit wires the modal's UI honestly using the VERIFIED counts from skills-rework-critique.md
 * for the plugins that research covered, and zero counts otherwise — never fabricating a count
 * the app hasn't actually read. */
function cascadeDataFor(section: SkillSection): CascadeConfirmData {
  if (!section.isPlugin) {
    return { kind: "personal-bulk", sourceName: section.heading, skillCount: section.items.length };
  }

  const name = section.pluginName ?? section.heading;
  const verified: Record<string, { agentCount: number; hookCount: number; hasMcpServer: boolean; commandCount: number }> = {
    "compound-engineering": { agentCount: 43, hookCount: 0, hasMcpServer: false, commandCount: 0 },
    superpowers: { agentCount: 0, hookCount: 4, hasMcpServer: false, commandCount: 0 },
    "shopify-plugin": { agentCount: 0, hookCount: 0, hasMcpServer: true, commandCount: 0 },
    "pr-review-toolkit": { agentCount: 6, hookCount: 0, hasMcpServer: false, commandCount: 1 },
    "commit-commands": { agentCount: 0, hookCount: 0, hasMcpServer: false, commandCount: 3 },
  };
  const known = verified[name];
  return {
    kind: "plugin",
    sourceName: name,
    skillCount: section.items.length,
    agentCount: known?.agentCount ?? 0,
    hookCount: known?.hookCount ?? 0,
    hasMcpServer: known?.hasMcpServer ?? false,
    commandCount: known?.commandCount ?? 0,
  };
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
        Create a <span className="font-mono">SKILL.md</span> under{" "}
        <span className="font-mono">~/.claude/skills/&lt;name&gt;/</span> and it will show up
        here automatically.
      </p>
      <button
        type="button"
        onClick={onNewSkill}
        className="mt-1 flex h-8 items-center rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90"
      >
        New skill
      </button>
    </div>
  );
}

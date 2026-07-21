import { useState } from "react";
import type { SkillListItem } from "../../lib/skills-api";
import { sourceLabel, tierScopeLabel } from "../../lib/skills-api";
import { Chip } from "./Chip";
import { SkillToggle } from "./SkillToggle";
import { PanelSash } from "./PanelSash";
import { usePanelWidth } from "../../hooks/usePanelWidth";
import { useSkillContent } from "../../hooks/useSkillContent";
import { useDeleteSkill } from "../../hooks/useSkillCrud";
import { CascadeConfirmModal, type CascadeConfirmData } from "./CascadeConfirmModal";
import { RenameSkillModal } from "./RenameSkillModal";

/**
 * The 400px (now resizable, 320–min(1200,70vw) per D10) detail panel — design-guidelines.md
 * "Detail panel pattern": header, per-scope state, frontmatter-as-form, file utilities, content
 * peek, sticky footer. R1u-b's headline fix lives in the "Enabled per scope" section below.
 *
 * W4 adds Rename/Delete here (personal/project scope only — plugin skills keep the
 * "Adopt into truth repo" stub). The in-panel editor itself is intentionally NOT part of this
 * unit anymore — the owner rejected the mode-switch design and CodeMirror; that surface will be
 * re-briefed separately once a library/approach is picked. "Open in editor" stays a disabled
 * stub, same as before this unit, so nothing here promises an editing experience it doesn't have.
 */
export function SkillDetailPanel({
  item,
  onClose,
}: {
  item: SkillListItem;
  onClose: () => void;
}) {
  const fm = item.frontmatter;
  const { width, startDrag, isDragging, resetWidth, MIN_WIDTH, MAX_WIDTH } = usePanelWidth();
  const { data: content, isLoading: contentLoading, isError: contentError } = useSkillContent(
    item.surface.path,
  );

  const [deleteConfirm, setDeleteConfirm] = useState<CascadeConfirmData | null>(null);
  const [deleteDryRunError, setDeleteDryRunError] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);

  const deleteSkill = useDeleteSkill();

  async function handleDeleteClick() {
    setDeleteDryRunError(null);
    try {
      const diff = await deleteSkill.dryRun(item.surface.path);
      setDeleteConfirm({
        kind: "skill-delete",
        skillName: item.invocationName,
        filePaths: diff.files.map((f) => f.path),
        onConfirm: async () => {
          await deleteSkill.apply(item.surface.path, diff);
          onClose();
        },
      });
    } catch (err) {
      setDeleteDryRunError(err instanceof Error ? err.message : "Could not check what would be deleted.");
    }
  }

  return (
    <div
      className="col-start-3 row-span-2 row-start-1 flex min-h-0"
      style={{ width }}
    >
      <PanelSash onPointerDown={startDrag} isDragging={isDragging} onDoubleClick={resetWidth} />

      <aside
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto border-l border-border-subtle"
        data-hairline
        aria-label={`${item.invocationName} details`}
      >
        {/*
          Namespaced plugin skills produce long identifiers
          (compound-engineering:ce-riffrec-feedback-analysis). At text-title with no
          constraint the name wrapped to three lines and shoved the source chip and close
          button out of alignment. One line, ellipsized, full value in the tooltip — the
          panel header is an identifier, not prose.
        */}
        <div className="flex items-center gap-2 border-b border-border-subtle px-4 pb-3 pt-3.5">
          <span
            className="min-w-0 flex-1 truncate text-title font-semibold"
            title={item.invocationName}
          >
            {item.invocationName}
          </span>
          <span className="shrink-0">
            <Chip title={sourceLabel(item.source)}>{sourceLabel(item.source)}</Chip>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ml-auto flex h-6 w-6 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            ✕
          </button>
        </div>

        <div className="border-b border-border-subtle px-4 py-3.5">
          <div className="mb-2.5 text-xs text-text-faint">
            {item.isPluginSkill ? "Enabled" : "Enabled per scope"}
          </div>
          {item.isPluginSkill ? (
            /*
              Two labels + a toggle do not fit on one 400px row: "via plugin enablement" and
              "not reachable by skillOverrides" collided. Stack the explanation under the
              label instead of fighting for horizontal space — min-h rather than fixed h-7 so
              the row grows with its content.
            */
            <div className="flex min-h-7 items-start gap-3">
              <div className="flex min-w-0 flex-col">
                <span className="text-text-muted">via plugin enablement</span>
                <span className="text-xs text-text-faint">not reachable by skillOverrides</span>
              </div>
              <span className="ml-auto mt-0.5 shrink-0">
                <SkillToggle
                  state="on"
                  inertReason="skillOverrides does not reach plugin skills — disable via /plugin instead."
                />
              </span>
            </div>
          ) : (
            <PerScopeRows item={item} />
          )}
        </div>

        <div className="border-b border-border-subtle px-4 py-3.5">
          <div className="mb-2.5 text-xs text-text-faint">Frontmatter</div>

          <div className="mb-2.5">
            <label className="mb-1 block text-xs text-text-faint">
              Description — how Claude decides to invoke it
            </label>
            <input
              type="text"
              readOnly
              value={fm.description ?? ""}
              className="h-[30px] w-full cursor-not-allowed rounded-control border border-border bg-bg-app px-2.5 text-text-muted"
            />
          </div>

          <div className="flex h-[26px] items-center gap-2 text-ui text-text-muted">
            <span
              className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${fm.disableModelInvocation ? "border-text bg-text text-bg-app" : "border-border-strong bg-bg-app"}`}
            >
              {fm.disableModelInvocation ? "✓" : ""}
            </span>
            Manual-only (disable model invocation)
          </div>
          <div className="flex h-[26px] items-center gap-2 text-ui text-text-muted">
            <span
              className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${fm.allowedTools ? "border-text bg-text text-bg-app" : "border-border-strong bg-bg-app"}`}
            >
              {fm.allowedTools ? "✓" : ""}
            </span>
            Allowed tools restricted
            {fm.allowedTools ? (
              <span className="ml-1 text-xs text-text-faint">{fm.allowedTools.join(" · ")}</span>
            ) : null}
          </div>
          <div className="flex h-[26px] items-center gap-2 text-ui text-text-muted">
            <span
              className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${fm.model ? "border-text bg-text text-bg-app" : "border-border-strong bg-bg-app"}`}
            >
              {fm.model ? "✓" : ""}
            </span>
            Model override
            {fm.model ? <span className="ml-1 font-mono text-xs text-text-faint">{fm.model}</span> : null}
          </div>

          {Object.keys(fm.unknownKeys).length > 0 ? (
            <div className="mt-2.5">
              <div className="mb-1 text-xs text-text-faint">
                Unknown keys — preserved, not read by Claude Code
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(fm.unknownKeys).map((k) => (
                  <Chip key={k} variant="quiet">
                    {k}
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}

          {fm.nameDivergesFromDirectory ? (
            <div className="mt-2.5 text-xs text-warn">
              Frontmatter name &quot;{fm.name}&quot; differs from the invocation name — the directory
              name (&quot;{item.invocationName.split(":").pop()}&quot;) is what Claude actually invokes.
            </div>
          ) : null}
        </div>

        <div className="border-b border-border-subtle px-4 py-3.5">
          <div className="mb-2.5 text-xs text-text-faint">File</div>
          <div className="overflow-hidden text-ellipsis whitespace-nowrap rounded-control border border-border-subtle bg-bg-app px-2.5 py-2 font-mono text-[11.5px] text-text-muted">
            {item.surface.path}
          </div>
          {item.surface.isSymlink ? (
            <div className="mt-1.5 text-xs text-text-faint">
              Symlink → <span className="font-mono">{item.surface.realPath}</span>
            </div>
          ) : null}

          {deleteDryRunError ? (
            <div className="mt-2.5 rounded-control border border-border-subtle bg-bg-app px-2.5 py-2 text-xs text-danger">
              {deleteDryRunError}
            </div>
          ) : null}

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled
              title="The full editor is being re-scoped — this screen stays read-only for content until it ships."
              className="h-[26px] cursor-not-allowed rounded-control border border-border px-2.5 text-xs text-text-faint"
            >
              Open in editor
            </button>
            {item.isPluginSkill ? (
              <button
                type="button"
                disabled
                title="Plugin skills live in the marketplace cache and are owned by the marketplace — this is a stub explaining the honest path, not a silent edit of a cache file."
                className="h-[26px] cursor-not-allowed rounded-control border border-border px-2.5 text-xs text-text-faint"
              >
                Adopt into truth repo
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setRenameOpen(true)}
                  className="h-[26px] rounded-control border border-border px-2.5 text-xs text-text-muted hover:border-border-strong hover:text-text"
                >
                  Rename
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteClick()}
                  className="h-[26px] rounded-control border border-border px-2.5 text-xs text-danger hover:border-danger"
                >
                  Delete
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(item.surface.path)}
              className="h-[26px] rounded-control border border-border px-2.5 text-xs text-text-muted hover:border-border-strong hover:text-text"
            >
              Copy path
            </button>
          </div>
        </div>

        <div className="px-4 py-3.5">
          <div className="mb-2.5 flex items-center text-xs text-text-faint">
            <span>Content</span>
            <span className="ml-auto font-mono text-[11px]">⏎ full editor</span>
          </div>
          {contentLoading ? (
            <div className="rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-text-faint">
              Loading…
            </div>
          ) : contentError ? (
            <div className="rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-danger">
              Could not load content.
            </div>
          ) : (
            <div className="relative max-h-[150px] overflow-hidden rounded-control border border-border-subtle bg-bg-app px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-text-muted">
              <pre className="whitespace-pre-wrap break-words">{content}</pre>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-b from-transparent to-bg-raised" />
            </div>
          )}
          <p className="mt-2 max-w-[52ch] text-xs text-text-faint">
            Read-only peek — the full editor is being re-scoped (mode/library decision pending);{" "}
            <span className="font-mono">⏎</span> is reserved for it and does nothing yet.
          </p>
        </div>

        <div className="mt-auto sticky bottom-0 flex items-center gap-2.5 border-t border-border-subtle bg-bg-app px-4 py-3">
          <span
            className="text-xs text-text-faint"
            title="Settings changes (including skillOverrides) are watched and applied without a restart."
          >
            applies live
          </span>
          <span className="ml-auto text-xs text-text-faint">
            {width}px · drag the left edge ({MIN_WIDTH}–{Math.round(MAX_WIDTH)})
          </span>
        </div>
      </aside>

      <CascadeConfirmModal data={deleteConfirm} onClose={() => setDeleteConfirm(null)} />
      <RenameSkillModal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        surfacePath={item.surface.path}
        currentName={item.invocationName}
      />
    </div>
  );
}

/**
 * "Enabled per scope" — the killer control (design-guidelines.md). Renders one row per
 * settings tier actually present in `item.override.perTier` (server-computed — see
 * app/server/src/core/skills.ts's computeEffectiveSkillOverride), in precedence order. Each
 * row shows THAT TIER'S OWN value (or "no override set" if the tier doesn't mention this
 * skill) and marks the winner. This is the fix for R1u's single hardcoded "Global" row — the
 * data was always real (winningSource), but every other tier's own value was discarded before
 * it ever reached the UI.
 */
function PerScopeRows({ item }: { item: SkillListItem }) {
  const perTier = item.override?.perTier ?? [];

  if (perTier.length === 0) {
    return <div className="text-xs text-text-faint">No settings tiers resolved for this scope.</div>;
  }

  return (
    <div className="flex flex-col gap-0.5">
      {perTier.map((tier) => (
        <div key={tier.source} className="flex h-7 items-center gap-2">
          <span className="text-text-muted">{tierScopeLabel(tier.source)}</span>
          {tier.value === undefined ? (
            <span className="text-xs text-text-faint">no override set</span>
          ) : (
            <span className="text-xs text-text-faint">
              defines <span className="font-mono">{tier.value}</span>
            </span>
          )}
          {tier.isWinner ? (
            <span className="text-xs text-text-faint">
              {perTier.length > 1 ? "— wins" : ""}
            </span>
          ) : tier.value !== undefined ? (
            <span className="text-xs text-text-faint">— shadowed</span>
          ) : null}
          <span className="ml-auto shrink-0">
            <SkillToggle state={tier.isWinner ? item.override?.state : (tier.value ?? undefined)} />
          </span>
        </div>
      ))}
      {item.override?.winningSource === undefined ? (
        <div className="mt-1 text-xs text-text-faint">
          No tier defines an override — effective state is the default (&quot;on&quot;).
        </div>
      ) : null}
    </div>
  );
}

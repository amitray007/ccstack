import type { SkillListItem } from "../../lib/skills-api";
import { sourceLabel } from "../../lib/skills-api";
import { Chip } from "./Chip";
import { SkillToggle } from "./SkillToggle";

/**
 * The 400px detail panel — design-guidelines.md "Detail panel pattern": header, per-scope
 * state, frontmatter-as-form, file utilities, content peek, sticky footer. R1u is read-only:
 * every control here that would mutate is present but inert (grayed labels, disabled inputs),
 * per the unit brief's instruction to render the anatomy and say so rather than skip it.
 */
export function SkillDetailPanel({
  item,
  onClose,
}: {
  item: SkillListItem;
  onClose: () => void;
}) {
  const fm = item.frontmatter;

  return (
    <aside className="col-start-3 row-span-2 row-start-1 flex min-h-0 flex-col overflow-y-auto border-l border-border-subtle" data-hairline>
      <div className="flex items-center gap-2 border-b border-border-subtle px-4 pb-3 pt-3.5">
        <span className="text-title font-semibold">{item.invocationName}</span>
        <Chip>{sourceLabel(item.source)}</Chip>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="ml-auto flex h-6 w-6 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover hover:text-text"
        >
          ✕
        </button>
      </div>

      <div className="border-b border-border-subtle px-4 py-3.5">
        <div className="mb-2.5 text-xs text-text-faint">
          {item.isPluginSkill ? "Enabled" : "Enabled per scope"}
        </div>
        {item.isPluginSkill ? (
          <div className="flex h-7 items-center">
            <span className="text-text-muted">via plugin enablement</span>
            <span className="ml-auto flex items-center gap-2">
              <span className="text-xs text-text-faint">not reachable by skillOverrides</span>
              <SkillToggle state="on" inertReason="skillOverrides does not reach plugin skills — disable via /plugin instead." />
            </span>
          </div>
        ) : (
          <div className="flex h-7 items-center">
            <span className="text-text-muted">Global</span>
            <span className="ml-auto flex items-center gap-2">
              {item.override?.winningSource ? (
                <span className="text-xs text-text-faint">from {item.override.winningSource}</span>
              ) : (
                <span className="text-xs text-text-faint">no override set</span>
              )}
              <SkillToggle state={item.override?.state} />
            </span>
          </div>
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
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            className="h-[26px] rounded-control border border-border px-2.5 text-xs text-text-muted hover:border-border-strong hover:text-text"
          >
            Open in editor
          </button>
          <button
            type="button"
            onClick={() => void navigator.clipboard?.writeText(item.surface.path)}
            className="h-[26px] rounded-control border border-border px-2.5 text-xs text-text-muted hover:border-border-strong hover:text-text"
          >
            Copy path
          </button>
          {item.isPluginSkill ? (
            <button
              type="button"
              disabled
              title="Write paths ship in a later unit (W-series) — this screen is read-only."
              className="h-[26px] cursor-not-allowed rounded-control border border-border px-2.5 text-xs text-text-faint"
            >
              Adopt into truth repo
            </button>
          ) : null}
        </div>
      </div>

      <div className="px-4 py-3.5">
        <div className="mb-2.5 text-xs text-text-faint">Content</div>
        <div className="text-xs text-text-faint">
          Full editor and content preview ship in a later unit — this build's Skills screen is
          read-only per R1u's scope.
        </div>
      </div>

      <div className="mt-auto sticky bottom-0 flex items-center gap-2.5 border-t border-border-subtle bg-bg-app px-4 py-3">
        <span className="text-xs text-text-faint" title="Settings changes (including skillOverrides) are watched and applied without a restart.">
          applies live
        </span>
      </div>
    </aside>
  );
}

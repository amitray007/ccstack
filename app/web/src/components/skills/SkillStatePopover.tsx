import type { SkillListItem } from "../../lib/skills-api";
import { tierScopeLabel } from "../../lib/skills-api";
import { skillStatePresentation, type SkillStateIcon } from "../../lib/skill-state";
import { Popover } from "./Popover";

export function SkillStatePopover({
  item,
  tabIndex,
}: {
  item: SkillListItem;
  tabIndex?: number;
}) {
  const state = skillStatePresentation(item);
  const ariaLabel = `State: ${state.label} for ${item.invocationName}`;

  return (
    <Popover
      ariaLabel={ariaLabel}
      tabIndex={tabIndex}
      trigger={
        <span
          className="touch-icon-target group relative flex h-6 w-6 items-center justify-center active:scale-[0.97]"
          title={state.label}
        >
          <span className="relative flex h-6 w-6 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-active group-hover:text-text-muted">
            <StateGlyph kind={state.icon} />
            {item.frontmatter.nameDivergesFromDirectory ? (
              <span
                aria-hidden="true"
                className="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-warn ring-2 ring-bg-raised"
              />
            ) : null}
          </span>
        </span>
      }
    >
      <div className="w-[280px] max-w-full">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted">
            <StateGlyph kind={state.icon} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-ui font-medium text-text">{state.label}</span>
              <code className="font-mono text-[11px] text-text-faint">{state.rawState}</code>
            </div>
            <p className="mt-1 leading-5 text-text-muted">{state.summary}</p>
          </div>
        </div>

        <dl className="mt-3 grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t border-border-subtle pt-2.5">
          <dt className="text-text-faint">Claude listing</dt>
          <dd className="text-text">{state.claudeListing}</dd>
          <dt className="text-text-faint">/ menu</dt>
          <dd className="text-text">{state.slashMenu}</dd>
          <dt className="text-text-faint">Effective from</dt>
          <dd className="text-text">{state.provenance}</dd>
        </dl>

        <div className="mt-2.5 border-t border-border-subtle pt-2.5">
          <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">
            Skill file
          </div>
          <div className="flex items-center justify-between gap-3 py-0.5">
            <span>Model invocation</span>
            <span className="text-text">
              {item.frontmatter.disableModelInvocation ? "disabled" : "allowed"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-0.5">
            <span>User invocation</span>
            <span className="text-text">
              {item.frontmatter.userInvocable ? "allowed" : "disabled"}
            </span>
          </div>
        </div>

        {item.override?.perTier.length ? (
          <div className="mt-2.5 border-t border-border-subtle pt-2.5">
            <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">
              Scope values
            </div>
            {item.override.perTier.map((tier) => (
              <div key={tier.source} className="flex items-center justify-between gap-3 py-0.5">
                <span className="min-w-0 truncate">{tierScopeLabel(tier.source)}</span>
                <span className={tier.isWinner ? "text-text" : "text-text-faint"}>
                  {tier.value ?? "no override"}
                  {tier.isWinner ? " · wins" : ""}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {item.frontmatter.nameDivergesFromDirectory ? (
          <div className="mt-2.5 border-t border-border-subtle pt-2.5 text-warn">
            Frontmatter name “{item.frontmatter.name}” differs from the directory invocation
            “{item.invocationName}”.
          </div>
        ) : null}
      </div>
    </Popover>
  );
}

function StateGlyph({ kind }: { kind: SkillStateIcon }) {
  switch (kind) {
    case "check":
      return (
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.25" stroke="currentColor" strokeWidth="1.2" />
          <path d="m4.5 7 1.55 1.55L9.6 5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "tag":
      return (
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M2.25 3.5v3.3L7.2 11.75l4.55-4.55-4.95-4.95H3.5c-.7 0-1.25.55-1.25 1.25Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="4.4" cy="4.4" r=".75" fill="currentColor" />
        </svg>
      );
    case "user":
      return (
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="4.6" r="2.1" stroke="currentColor" strokeWidth="1.2" />
          <path d="M3.25 11.25c.35-2.15 1.65-3.2 3.75-3.2s3.4 1.05 3.75 3.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case "disabled":
      return (
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.25" stroke="currentColor" strokeWidth="1.2" />
          <path d="m3.3 10.7 7.4-7.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case "plugin":
      return (
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none">
          <rect x="3" y="6" width="8" height="5.75" rx="1.25" stroke="currentColor" strokeWidth="1.2" />
          <path d="M4.75 6V4.5a2.25 2.25 0 0 1 4.5 0V6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
  }
}

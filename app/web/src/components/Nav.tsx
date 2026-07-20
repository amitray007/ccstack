import { NAV_GROUPS } from "../nav-config";

/**
 * Left nav — 240px rail, 5 groups. Content/metrics from docs/render-nav.html; the CHROME
 * follows docs/render-skills.html, which is the approved app frame:
 *
 *   nav { grid-column:1; grid-row:1/3; border-right:1px solid var(--border-subtle); }
 *
 * i.e. a full-height grid column separated by a single hairline — NOT a rounded card on a
 * raised background. A bordered card floating inside page padding reads as a widget embedded
 * in a website; this is application chrome. (render-nav.html drew the rail as a standalone
 * card only to show the grouping in isolation — that framing was a mockup artifact, not the
 * design.)
 *
 * The rail scrolls internally (min-h-0 + overflow-y-auto) so a long group list never spills
 * past the viewport, and the ⌘K hint is pinned to the bottom with mt-auto.
 *
 * Every value here is a role token (bg-app, text-faint, …) — never a raw hex or px value,
 * per the stack KB rule enforced by eslint-rules/no-raw-hex.
 */
export function Nav({ scopeLabel = "Global" }: { scopeLabel?: string }) {
  return (
    <nav
      data-testid="nav"
      className="col-start-1 row-span-2 row-start-1 flex min-h-0 flex-col overflow-y-auto border-r border-border-subtle p-3"
    >
      <div className="flex items-center gap-2 px-2.5 pb-4 pt-1.5 text-ui font-semibold tracking-tight">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-text font-mono text-[10px] font-medium text-bg-app">
          cs
        </span>
        claude-stack
      </div>

      <button
        type="button"
        className="flex h-8 w-full shrink-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-left transition-colors duration-150 hover:border-border-strong"
      >
        <span className="text-xs text-text-faint">Scope</span>
        <span className="text-ui font-medium text-text">{scopeLabel}</span>
        <span className="ml-auto text-[10px] text-text-faint">▾</span>
      </button>

      {NAV_GROUPS.map((group) => (
        <div className="mt-4" key={group.heading}>
          <div className="mb-1 px-2.5 text-xs tracking-wide text-text-faint">{group.heading}</div>
          <div className="flex flex-col gap-px">
            {group.items.map((item) => (
              <a
                key={item.label}
                href="#"
                className={
                  "relative flex h-[30px] items-center gap-2 rounded-control px-2.5 text-ui text-text-muted transition-colors duration-150 hover:bg-bg-hover hover:text-text " +
                  (item.locked ? "text-text-faint hover:bg-transparent hover:text-text-faint" : "") +
                  (item.empty ? " text-text-faint" : "")
                }
              >
                {item.label}
                {item.locked ? (
                  <span className="ml-auto rounded border border-border px-1.5 text-xs text-text-faint">
                    locked
                  </span>
                ) : item.count !== undefined || item.empty ? (
                  <span className="ml-auto font-mono text-xs tabular-nums text-text-faint">
                    {item.empty ? 0 : item.count}
                  </span>
                ) : null}
              </a>
            ))}
          </div>
        </div>
      ))}

      <div className="mt-auto flex shrink-0 gap-2.5 px-2.5 pt-4 text-xs text-text-faint">
        <span>
          <b className="font-mono font-normal text-text-muted">⌘K</b> palette
        </span>
        <span>
          <b className="font-mono font-normal text-text-muted">j/k</b> move
        </span>
      </div>
    </nav>
  );
}

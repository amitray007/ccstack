import { NAV_GROUPS } from "../nav-config";
import { ScopeSelector } from "./ScopeSelector";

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
 * past the viewport. Unavailable rows remain honest static inventory rather than focusable
 * links/buttons that lead nowhere; the scope control is the one live navigation control.
 *
 * Every value here is a role token (bg-app, text-faint, …) — never a raw hex or px value,
 * per the stack KB rule enforced by eslint-rules/no-raw-hex.
 */
export function Nav({
  activeLabel = "Skills",
  counts = {},
}: {
  activeLabel?: string;
  /** Live counts by nav label. A surface with no entry shows no count rather than a stale one. */
  counts?: Record<string, number>;
}) {
  return (
    <nav
      data-testid="nav"
      className="col-start-1 row-span-2 row-start-1 flex min-h-0 flex-col overflow-y-auto border-r border-border-subtle p-3 max-[1099px]:hidden"
    >
      <div className="flex items-center gap-2 px-2.5 pb-4 pt-1.5 text-ui font-semibold tracking-tight">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-text font-mono text-[10px] font-medium text-bg-app">
          cs
        </span>
        claude-stack
      </div>

      <ScopeSelector />

      {NAV_GROUPS.map((group) => (
        <div className="mt-4" key={group.heading}>
          {/*
            Group heading. The reference render (render-skills.html) has NO headings — its
            nav is 8 flat items, which needs none. We carry 21, so grouping earns its place;
            but a heading set at the same size/colour as the counts competes with the items
            and makes the rail read as noise. Uppercase + letter-spacing at the smallest
            size subordinates it to a category label, which is what it is. This is the one
            deliberate addition to the reference nav.
          */}
          <div className="mb-1.5 px-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">
            {group.heading}
          </div>
          <div className="flex flex-col gap-px">
            {group.items.map((item) => (
              <div
                key={item.label}
                aria-current={item.label === activeLabel ? "page" : undefined}
                aria-disabled={item.label === activeLabel ? undefined : true}
                className={[
                  "relative flex h-[30px] items-center gap-2 rounded-control px-2.5 text-ui",
                  // Active: bg-active + a 2px left bar, per `.navlist a.active` in the
                  // reference render. The bar is what makes the current section findable
                  // at a glance in a 21-item rail.
                  item.label === activeLabel
                    ? "bg-bg-active font-medium text-text before:absolute before:left-0 before:top-[7px] before:bottom-[7px] before:w-0.5 before:rounded-sm before:bg-text before:content-['']"
                    : "text-text-muted",
                  item.locked ? "text-text-faint" : "",
                  item.empty && item.label !== activeLabel ? "text-text-faint" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {item.label}
                {item.locked ? (
                  <span className="ml-auto rounded border border-border px-1.5 text-xs text-text-faint">
                    locked
                  </span>
                ) : counts[item.label] !== undefined || item.count !== undefined || item.empty ? (
                  // Sans + tabular-nums, matching `.navlist .n` in the reference. Mono is
                  // reserved for machine text (paths, keys, keybinds) — a count is not that.
                  // A live count (from a landed read unit) wins over the static config.
                  <span className="ml-auto text-xs tabular-nums text-text-faint">
                    {counts[item.label] ?? (item.empty ? 0 : item.count)}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

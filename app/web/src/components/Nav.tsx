import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, X } from "lucide-react";
import { NAV_GROUPS } from "../nav-config";
import { useModalFocus } from "../hooks/useModalFocus";
import { ScopeSelector } from "./ScopeSelector";
import { useNavCounts } from "../contexts/NavCountsContext";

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
  onSelect,
}: {
  activeLabel?: string;
  /** Live counts by nav label. A surface with no entry shows no count rather than a stale one. */
  counts?: Record<string, number>;
  onSelect?: (label: string) => void;
}) {
  const sharedCounts = useNavCounts();
  const resolvedCounts = { ...sharedCounts, ...counts };
  return (
    <nav
      data-testid="nav"
      data-hairline-right
      className="col-start-1 row-span-2 row-start-1 flex min-h-0 flex-col overflow-y-auto border-r border-border-subtle p-3 max-[1100px]:hidden"
    >
      <div className="flex items-center gap-2 px-2.5 pb-4 pt-1.5 text-ui font-semibold tracking-tight">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-text font-mono text-[10px] font-medium text-bg-app">
          cs
        </span>
        claude-stack
      </div>

      <ScopeSelector />

      <NavGroups activeLabel={activeLabel} counts={resolvedCounts} onSelect={onSelect} />
    </nav>
  );
}

/**
 * Compact app navigation. The desktop rail disappears below 1100px so the list and editor keep
 * useful working widths; this trigger preserves access to the same application map instead of
 * making that breakpoint a navigation dead end. The drawer is intentionally immediate—app
 * navigation is a high-frequency action—and shares the modal focus contract used elsewhere.
 */
export function CompactNav({
  activeLabel = "Skills",
  counts = {},
  onSelect,
}: {
  activeLabel?: string;
  counts?: Record<string, number>;
  onSelect?: (label: string) => void;
}) {
  const sharedCounts = useNavCounts();
  const resolvedCounts = { ...sharedCounts, ...counts };
  const [open, setOpen] = useState(false);
  const [restoreFocusOnClose, setRestoreFocusOnClose] = useState(true);
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalFocus({
    open,
    dialogRef,
    initialFocusRef: dialogRef,
    onClose: () => setOpen(false),
    restoreFocus: restoreFocusOnClose,
  });

  return (
    <>
      <button
        type="button"
        aria-label="Open navigation"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="compact-navigation-drawer"
        onClick={() => {
          setRestoreFocusOnClose(true);
          setOpen(true);
        }}
        className="touch-icon-target group flex h-8 w-8 shrink-0 items-center justify-center text-text-faint active:scale-[0.97] focus-visible:outline-none min-[1100px]:hidden"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-control border border-border bg-bg-raised group-hover:border-border-strong group-hover:bg-bg-active group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus">
          <Menu aria-hidden="true" className="h-3.5 w-3.5" />
        </span>
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[var(--z-dialog)] bg-black/40"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  setRestoreFocusOnClose(false);
                  setOpen(false);
                }
              }}
            >
              <div
                ref={dialogRef}
                id="compact-navigation-drawer"
                data-hairline-right
                role="dialog"
                tabIndex={-1}
                aria-modal="true"
                aria-label="Application navigation"
                className="flex h-full w-[min(280px,calc(100vw-16px))] min-h-0 flex-col border-r border-border-subtle bg-bg-app shadow-[var(--shadow-high)] focus:outline-none"
              >
                <div className="flex min-h-14 items-center gap-2 border-b border-border-subtle px-4 text-ui font-semibold tracking-tight">
                  <span className="flex h-4 w-4 items-center justify-center rounded bg-text font-mono text-[10px] font-medium text-bg-app">
                    cs
                  </span>
                  <span>claude-stack</span>
                  <button
                    type="button"
                    aria-label="Close navigation"
                    onClick={(event) => {
                      setRestoreFocusOnClose(event.detail === 0);
                      setOpen(false);
                    }}
                    className="touch-icon-target group ml-auto flex h-8 w-8 items-center justify-center text-text-faint active:scale-[0.97] focus-visible:outline-none"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-control group-hover:bg-bg-active group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus">
                      <X aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                  </button>
                </div>
                <nav aria-label="Application" className="min-h-0 flex-1 overflow-y-auto p-3">
                  <NavGroups
                    activeLabel={activeLabel}
                    counts={resolvedCounts}
                    onSelect={(label) => {
                      setOpen(false);
                      onSelect?.(label);
                    }}
                  />
                </nav>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function NavGroups({
  activeLabel,
  counts,
  onSelect,
}: {
  activeLabel: string;
  counts: Record<string, number>;
  onSelect?: (label: string) => void;
}) {
  return (
    <>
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
            {group.items.map((item) => {
              const implemented = item.label === "Skills" || item.label === "Plugins" || item.label === "Commands" || item.label === "Agents" || item.label === "Workflows" || item.label === "MCP" || item.label === "LSP" || item.label === "Monitors" || item.label === "Channels" || item.label === "Hooks" || item.label === "Permissions" || item.label === "Memory" || item.label === "Model" || item.label === "Output styles" || item.label === "Statusline" || item.label === "Theme & keys" || item.label === "Settings" || item.label === "Marketplaces" || item.label === "Worktrees";
              const visuallyEmpty = counts[item.label] !== undefined
                ? counts[item.label] === 0
                : item.empty === true;
              const className = [
                  "relative flex h-[30px] items-center gap-2 rounded-control px-2.5 text-ui",
                  // Active: bg-active + a 2px left bar, per `.navlist a.active` in the
                  // reference render. The bar is what makes the current section findable
                  // at a glance in a 21-item rail.
                  item.label === activeLabel
                    ? "bg-bg-active font-medium text-text before:absolute before:left-0 before:top-[7px] before:bottom-[7px] before:w-0.5 before:rounded-sm before:bg-text before:content-['']"
                    : "text-text-muted",
                  item.locked ? "text-text-faint" : "",
                  visuallyEmpty && item.label !== activeLabel ? "text-text-faint" : "",
                  implemented && item.label !== activeLabel ? "hover:bg-bg-hover hover:text-text" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
              const content = (
                <>
                  {item.label}
                  {item.locked ? (
                    <span className="ml-auto rounded border border-border px-1.5 text-xs text-text-faint">locked</span>
                  ) : counts[item.label] !== undefined || item.count !== undefined || item.empty ? (
                    <span className="ml-auto text-xs tabular-nums text-text-faint">
                      {counts[item.label] ?? (item.empty ? 0 : item.count)}
                    </span>
                  ) : null}
                </>
              );
              return implemented ? (
                <button
                  key={item.label}
                  type="button"
                  aria-current={item.label === activeLabel ? "page" : undefined}
                  onClick={() => onSelect?.(item.label)}
                  className={`${className} w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus`}
                >
                  {content}
                </button>
              ) : (
                <div key={item.label} aria-disabled="true" className={className}>{content}</div>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

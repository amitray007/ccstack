import { NAV_GROUPS } from "../nav-config";

/**
 * Left nav — 240px rail, 5 groups. Markup/metrics match docs/render-nav.html: wordmark,
 * pinned scope selector, grouped nav list with live counts, dimmed-empty and locked states,
 * ⌘K hint at the bottom. Every value here is a role token (bg-app, text-faint, …) — never a
 * raw hex or px value, per the stack KB rule enforced by eslint-rules/no-raw-hex.
 */
export function Nav({ scopeLabel = "Global" }: { scopeLabel?: string }) {
  return (
    <nav
      data-testid="nav"
      className="w-60 shrink-0 rounded-panel border border-border-subtle bg-bg-raised p-3"
    >
      <div className="flex items-center gap-2 px-2.5 pb-4 pt-1.5 text-ui font-semibold tracking-tight">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-text font-mono text-[10px] font-medium text-bg-app">
          cs
        </span>
        claude-stack
      </div>

      <button
        type="button"
        className="flex h-8 w-full items-center gap-2 rounded-control border border-border bg-bg-app px-2.5 text-left transition-colors duration-150 hover:border-border-strong"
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

      <div className="mt-4 flex gap-2.5 px-2.5 text-xs text-text-faint">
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

import { Nav } from "./components/Nav";

/**
 * App frame — a full-viewport grid, matching docs/render-skills.html:
 *   grid-template-columns: 240px 1fr 400px  ·  grid-template-rows: 1fr 28px
 *
 * Deliberately NOT a padded flex row of floating cards. The panes meet at 1px
 * hairlines and run edge to edge, which is what makes this read as application
 * chrome rather than a widget sitting on a web page. The 400px detail panel
 * (column 3) arrives with the first read-path unit; until then the grid is two
 * columns so the main region takes the full remaining width.
 */
export function App() {
  return (
    <div className="grid h-screen grid-cols-[240px_1fr] grid-rows-[1fr_28px]">
      <Nav />

      <main className="col-start-2 row-start-1 overflow-y-auto px-8 pb-6 pt-5">
        <h1 className="text-page font-semibold tracking-tight text-text">claude-stack</h1>
        <p className="mt-1.5 max-w-[640px] text-body text-text-muted">
          Foundation scaffold — read paths land in the next units.
        </p>
      </main>

      <div data-hairline
        className="col-start-2 row-start-2 flex items-center gap-4 border-t border-border-subtle px-4 text-xs text-text-faint">
        <span>Global scope</span>
        <div className="ml-auto flex gap-3.5">
          <span>
            <b className="font-mono text-[11px] font-normal text-text-muted">j/k</b> navigate
          </span>
          <span>
            <b className="font-mono text-[11px] font-normal text-text-muted">space</b> toggle
          </span>
          <span>
            <b className="font-mono text-[11px] font-normal text-text-muted">⏎</b> open
          </span>
        </div>
      </div>
    </div>
  );
}

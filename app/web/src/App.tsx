import { useState } from "react";
import { Nav } from "./components/Nav";
import { SkillsScreen } from "./components/skills/SkillsScreen";
import { useSkills } from "./hooks/useSkills";

/**
 * App frame — a full-viewport grid, matching docs/render-skills.html:
 *   grid-template-columns: 240px 1fr 400px  ·  grid-template-rows: 1fr 28px
 *
 * Deliberately NOT a padded flex row of floating cards. The panes meet at 1px
 * hairlines and run edge to edge, which is what makes this read as application
 * chrome rather than a widget sitting on a web page. The third column (400px
 * detail panel) only exists in the grid template while a row is selected —
 * with nothing selected the main region takes the full remaining width, same
 * as the pre-R1u two-column frame.
 */
export function App() {
  const [hasSelection, setHasSelection] = useState(false);

  // Live nav counts. Only surfaces with a real read model contribute one; the rest stay
  // countless rather than showing a hardcoded number the app cannot stand behind. Each
  // read-path unit wires its own count as it lands. TanStack Query dedupes this with
  // SkillsScreen's identical query, so it costs no extra request.
  const { data: skills } = useSkills();
  const navCounts = skills ? { Skills: skills.length } : {};

  return (
    <div
      className={`grid h-screen grid-rows-[1fr_28px] ${
        hasSelection ? "grid-cols-[240px_1fr_400px]" : "grid-cols-[240px_1fr]"
      }`}
    >
      <Nav activeLabel="Skills" counts={navCounts} />

      <SkillsScreen onSelectionChange={setHasSelection} />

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

import type { SkillListItem, SkillOverrideState } from "../../lib/skills-api";
import { sourceLabel } from "../../lib/skills-api";
import { SkillToggle } from "./SkillToggle";
import { Chip } from "./Chip";
import { MiddleTruncate } from "../MiddleTruncate";
import { OverflowMenu } from "./OverflowMenu";

/**
 * A single 36px list row — grid template `44px 1fr 140px 180px 32px` from render-skills.html's
 * `.row`/`.lhead` (toggle · name+description · source · state · overflow). Overridden/plugin
 * rows get a quiet state chip rather than a second row, matching the reference exactly.
 *
 * Roving tabindex (item 2, keyboard layer): `focused` is driven by SkillsScreen's j/k state,
 * not by the browser's natural tab order — only the currently-focused row has tabIndex 0,
 * every other row is -1, so Tab moves past the whole list in one stop and j/k does the
 * traversal. The 2px focus ring (design-guidelines.md: "never removed") is the same ring
 * `:focus-visible` uses elsewhere, just applied programmatically since the "focus" here is a
 * roving-tabindex concept, not always literal DOM focus (e.g. right after a filter changes).
 */
export function SkillRow({
  item,
  selected,
  focused,
  onSelect,
  onRequestToggleExplanation,
  onToggleOnOff,
  onSetState,
  rowRef,
}: {
  item: SkillListItem;
  selected: boolean;
  /** True when this is the roving-tabindex focus target. */
  focused: boolean;
  onSelect: () => void;
  /** Plugin-skill rows only: explains why the toggle is inert (skillOverrides can't reach
   * them) — never a "ships later" placeholder anymore, W2 is live. */
  onRequestToggleExplanation: (reason: string) => void;
  /** space / toggle click / row-menu Enable-Disable: binary on<->off (D1). */
  onToggleOnOff: () => void;
  /** Row-menu's explicit 4-state picker (D1: intermediates are menu/panel-only). */
  onSetState: (state: SkillOverrideState) => void;
  rowRef?: (el: HTMLDivElement | null) => void;
}) {
  const isOff = item.override?.state === "off";
  const dimmed = isOff && !item.isPluginSkill;

  const pluginReason = "skillOverrides does not reach plugin skills — disable via /plugin instead.";

  const menuItems = item.isPluginSkill
    ? [
        { key: "open", label: "Open panel", onSelect },
        { key: "toggle", label: "Disable", onSelect: () => onRequestToggleExplanation(pluginReason), disabled: true },
      ]
    : [
        { key: "open", label: "Open panel", onSelect },
        {
          key: "toggle",
          label: item.override?.state === "off" ? "Enable" : "Disable",
          onSelect: onToggleOnOff,
        },
        { key: "name-only", label: "Name only", onSelect: () => onSetState("name-only") },
        { key: "user-invocable-only", label: "User-invocable only", onSelect: () => onSetState("user-invocable-only") },
      ];

  return (
    <div
      ref={rowRef}
      role="row"
      tabIndex={focused ? 0 : -1}
      data-skill-row={item.surface.path}
      onClick={onSelect}
      // NOTE: no local onKeyDown for Enter here. The global keyboard layer
      // (useSkillsKeyboard, attached once on `document`) already handles Enter/j/k/Space for
      // whichever row is roving-tabindex-focused. A row-local Enter handler used to ALSO fire
      // (since the focused row is real DOM focus too), double-calling select() — which toggled
      // the panel open then immediately closed again, because select() treats a second call
      // with the same path as "deselect". One source of truth for Enter, not two.
      className={[
        "relative grid h-9 cursor-pointer grid-cols-[44px_1fr_168px_180px_32px] items-center border-b border-border-subtle pl-3 pr-2 last:border-b-0",
        "transition-colors duration-150",
        // 2px accent focus ring, never removed (design-guidelines.md) — box-shadow inset so
        // it doesn't get clipped by the row's overflow/border-radius neighbors.
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus",
        selected ? "bg-bg-active" : "hover:bg-bg-hover",
      ].join(" ")}
    >
      {selected ? (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-sm bg-text" />
      ) : null}

      {/*
        Plugin skills get NO control, not a disabled one. A disabled element is not focusable,
        so keyboard and screen-reader users could reach neither the inert toggle nor the
        `title` that explained it — the explanation was unreachable by exactly the users who
        most needed it (Adam Silver, "The problem with disabled buttons"). And a control that
        can NEVER work is the "hide" case, not the "disable" case (Smashing, "Hidden vs.
        Disabled in UX"). The row still says why, in visible text, via the source chip.
      */}
      {item.isPluginSkill ? (
        <span aria-hidden="true" />
      ) : (
        <SkillToggle state={item.override?.state} onToggle={onToggleOnOff} />
      )}

      <span className={`flex min-w-0 items-center gap-2 whitespace-nowrap text-ui font-medium ${dimmed ? "text-text-faint" : "text-text"}`}>
        <MiddleTruncate value={item.invocationName} max={38} />
        {/*
          12px, not 13px. The reference sets the description at body size because ITS names are
          short ("brainstorming", "codex") — the description reads as a trailing note. Our names
          run to 49 chars, so an equal-sized description competes with the identifier instead of
          supporting it. Dropping one step on the scale restores the hierarchy: name is the
          object, description is metadata about it.
        */}
        <span className="overflow-hidden text-ellipsis whitespace-nowrap text-xs font-normal text-text-faint">
          {item.frontmatter.description ?? "—"}
        </span>
      </span>

      {/*
        min-w-0 is required on EVERY grid cell that holds nowrap content: a grid item's
        default min-width is auto, so a chip like "compound-engineering" refuses to shrink
        and overflows into the next column. That was the overlapping text in the Source/State
        columns — the reference has min-width:0 on `.row .name` for exactly this reason, and
        the same rule has to apply to the chip cells.
      */}
      <span className="flex min-w-0">
        <Chip title={sourceLabel(item.source)}>{sourceLabel(item.source)}</Chip>
      </span>

      <span className="flex min-w-0 justify-start gap-1.5">
        {/*
          No "not togglable here" chip for plugin skills. With the inert toggle removed, the
          absence of a control plus the source chip already says it, and repeating it on 121 of
          174 rows turned the State column into noise. The panel carries the full explanation
          and the two real actions (disable plugin / adopt into truth repo).
        */}
        {item.isPluginSkill ? null : item.override?.state === "off" ? (
          <Chip variant="quiet">disabled</Chip>
        ) : item.override?.state === "name-only" || item.override?.state === "user-invocable-only" ? (
          <Chip variant="state">{item.override.state}</Chip>
        ) : item.frontmatter.nameDivergesFromDirectory ? (
          <Chip variant="warn">name ≠ &quot;{item.frontmatter.name}&quot;</Chip>
        ) : null}
      </span>

      <span className="flex justify-self-center" onClick={(e) => e.stopPropagation()}>
        <OverflowMenu items={menuItems} ariaLabel={`${item.invocationName} actions`} />
      </span>
    </div>
  );
}

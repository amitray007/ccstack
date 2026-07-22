import type { SkillListItem, SkillOverrideState } from "../../lib/skills-api";
import { SkillToggle } from "./SkillToggle";
import { MiddleTruncate } from "../MiddleTruncate";
import { OverflowMenu } from "./OverflowMenu";
import { SkillStatePopover } from "./SkillStatePopover";

/**
 * A single 36px list row: toggle · name/description · state detail · overflow. Source is not a
 * column because each section already names it; repeating "personal" 53 times made the list
 * wider and noisier without adding information.
 *
 * Roving tabindex (item 2, keyboard layer): only the current target has tabIndex 0 and every
 * other row is -1, so Tab visits the list once and j/k traverses it. Real DOM focus synchronizes
 * that target; the first visible row is the fallback before focus enters the list or after a
 * filter removes the previous target. The 2px focus ring is the design-guidelines.md "never
 * removed" ring and follows literal `:focus-visible` state.
 */
export function SkillRow({
  item,
  selected,
  focused,
  onSelect,
  onFocus,
  onToggleOnOff,
  onSetState,
  rowRef,
}: {
  item: SkillListItem;
  selected: boolean;
  /** True when this is the roving-tabindex focus target. */
  focused: boolean;
  onSelect: () => void;
  /** Synchronizes the roving tab stop when DOM focus arrives through any route. */
  onFocus: () => void;
  /** space / toggle click / row-menu Enable-Disable: binary on<->off (D1). */
  onToggleOnOff: () => void;
  /** Row-menu's explicit 4-state picker (D1: intermediates are menu/panel-only). */
  onSetState: (state: SkillOverrideState) => void;
  rowRef?: (el: HTMLDivElement | null) => void;
}) {
  const isOff = item.override?.state === "off";
  const dimmed = isOff;

  const menuItems = [
        { key: "open", label: selected ? "Close panel" : "Open panel", onSelect },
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
      role="listitem"
      aria-current={selected ? "true" : undefined}
      tabIndex={focused ? 0 : -1}
      data-capability-row={item.surface.path}
      onClick={onSelect}
      onFocus={onFocus}
      // NOTE: no local onKeyDown for Enter here. The global keyboard layer
      // (useSkillsKeyboard, attached once on `document`) already handles Enter/j/k/Space for
      // whichever row is roving-tabindex-focused. A row-local Enter handler used to ALSO fire
      // (since the focused row is real DOM focus too), double-calling select() — which toggled
      // the panel open then immediately closed again, because select() treats a second call
      // with the same path as "deselect". One source of truth for Enter, not two.
      className={[
        "skill-grid relative grid min-h-11 cursor-pointer items-center border-b border-border-subtle py-1 pl-3 pr-2 last:border-b-0",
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

      <SkillToggle
        state={item.override?.state}
        onToggle={onToggleOnOff}
        tabIndex={focused ? 0 : -1}
      />

      <span
        className={`flex min-w-0 flex-col justify-center overflow-hidden whitespace-nowrap py-0.5 text-ui font-medium ${dimmed ? "text-text-faint" : "text-text"}`}
      >
        <MiddleTruncate
          value={item.invocationName}
          max={52}
          className="block min-w-0 overflow-hidden text-ellipsis"
        />
        <span className="skill-description block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-xs font-normal leading-4 text-text-faint">
          {item.frontmatter.description ?? "—"}
        </span>
      </span>

      <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
        <SkillStatePopover item={item} tabIndex={focused ? 0 : -1} />
      </span>

      <span className="flex justify-self-center" onClick={(e) => e.stopPropagation()}>
        {menuItems.length > 0 ? (
          <OverflowMenu
            items={menuItems}
            ariaLabel={`${item.invocationName} actions`}
            tabIndex={focused ? 0 : -1}
          />
        ) : null}
      </span>
    </div>
  );
}

import { CheckCircle2, CircleSlash2, Info } from "lucide-react";
import type { CommandListItem } from "../../lib/commands-api";
import { MiddleTruncate } from "../MiddleTruncate";
import { Popover } from "../skills/Popover";

export function CommandRow({
  item,
  selected,
  focused,
  onSelect,
  onFocus,
  rowRef,
}: {
  item: CommandListItem;
  selected: boolean;
  focused: boolean;
  onSelect: () => void;
  onFocus: () => void;
  rowRef?: (element: HTMLDivElement | null) => void;
}) {
  const disabled = item.override?.state === "off";
  const ignoredName = item.frontmatter.ignoredName;

  return (
    <div
      ref={rowRef}
      role="listitem"
      aria-current={selected ? "true" : undefined}
      tabIndex={focused ? 0 : -1}
      data-capability-row={item.surface.path}
      onClick={onSelect}
      onFocus={onFocus}
      className={[
        "command-grid relative grid min-h-11 cursor-pointer items-center border-b border-border-subtle py-1 pl-3 pr-2 last:border-b-0",
        "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus",
        selected ? "bg-bg-active" : "hover:bg-bg-hover",
      ].join(" ")}
    >
      {selected ? <span className="absolute bottom-1.5 left-0 top-1.5 w-0.5 rounded-sm bg-text" /> : null}
      <span className={`flex min-w-0 flex-col justify-center overflow-hidden py-0.5 ${disabled ? "text-text-faint" : "text-text"}`}>
        <MiddleTruncate value={`/${item.invocationName}`} max={58} className="block min-w-0 overflow-hidden text-ellipsis text-ui font-medium" />
        <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-xs leading-4 text-text-faint">
          {item.frontmatter.description ?? (item.frontmatter.hasFrontmatter ? "No description" : "Legacy command without frontmatter")}
        </span>
      </span>
      <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
        <Popover
          ariaLabel={`${item.invocationName} state details`}
          trigger={
            <span className="touch-icon-target group flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover hover:text-text focus-visible:ring-2 focus-visible:ring-focus">
              {disabled ? <CircleSlash2 size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
            </span>
          }
        >
          <div className="flex max-w-[260px] flex-col gap-1.5">
            <div className="font-medium text-text">{disabled ? "Disabled" : "Available"}</div>
            <div>
              {item.isPluginCommand
                ? "Provided by an enabled plugin. Plugin command files are read-only here."
                : item.override?.winningSource
                  ? `Resolved from ${item.override.winningSource}.`
                  : "No skillOverrides entry changes this command."}
            </div>
          </div>
        </Popover>
      </span>
      <span className="flex justify-center">
        {ignoredName ? (
          <span title={`Frontmatter name '${ignoredName}' is ignored; the file path defines the slash command.`} className="text-text-faint">
            <Info size={14} aria-hidden="true" />
            <span className="sr-only">Frontmatter name is ignored</span>
          </span>
        ) : null}
      </span>
    </div>
  );
}

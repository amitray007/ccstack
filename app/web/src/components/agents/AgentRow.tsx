import { AlertTriangle, CheckCircle2, CircleSlash2 } from "lucide-react";
import type { AgentListItem } from "../../lib/agents-api";
import { MiddleTruncate } from "../MiddleTruncate";
import { OverflowMenu } from "../skills/OverflowMenu";
import { Popover } from "../skills/Popover";
import { SkillToggle } from "../skills/SkillToggle";

export function AgentRow({ item, selected, focused, canToggle, inertReason, onSelect, onFocus, onToggle, rowRef }: {
  item: AgentListItem;
  selected: boolean;
  focused: boolean;
  canToggle: boolean;
  inertReason?: string;
  onSelect: () => void;
  onFocus: () => void;
  onToggle: () => void;
  rowRef?: (element: HTMLDivElement | null) => void;
}) {
  const invalid = item.frontmatter.missingRequired.length > 0;
  const collision = item.duplicatePaths.length > 0;
  return (
    <div ref={rowRef} role="listitem" aria-current={selected ? "true" : undefined}
      tabIndex={focused ? 0 : -1} data-capability-row={item.surface.path}
      onClick={onSelect} onFocus={onFocus}
      className={["agent-grid relative grid min-h-11 cursor-pointer items-center border-b border-border-subtle py-1 pl-3 pr-2 last:border-b-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus", selected ? "bg-bg-active" : "hover:bg-bg-hover"].join(" ")}>
      {selected ? <span className="absolute bottom-1.5 left-0 top-1.5 w-0.5 rounded-sm bg-text" /> : null}
      <SkillToggle state={item.disabled ? "off" : "on"} onToggle={canToggle ? onToggle : undefined}
        inertReason={canToggle ? undefined : inertReason} tabIndex={focused ? 0 : -1} />
      <span className={`agent-primary-column flex min-w-0 flex-col overflow-hidden py-0.5 ${item.disabled ? "text-text-faint" : "text-text"}`}>
        <span className="flex min-w-0 items-center gap-1.5 text-ui font-medium">
          <MiddleTruncate value={item.invocationName} max={52} className="min-w-0 overflow-hidden text-ellipsis" />
          {collision || invalid ? <AlertTriangle size={13} className="shrink-0 text-warn" aria-label={collision ? "Duplicate agent name" : "Invalid agent"} /> : null}
        </span>
        <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-xs leading-4 text-text-faint">
          {item.frontmatter.description ?? `Missing ${item.frontmatter.missingRequired.join(" and ")}`}
        </span>
      </span>
      <span className="agent-model-column truncate text-xs text-text-faint">{item.frontmatter.model ?? "inherit"}</span>
      <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
        <Popover ariaLabel={`${item.invocationName} state details`} trigger={
          <span className="touch-icon-target group flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover hover:text-text focus-visible:ring-2 focus-visible:ring-focus">
            {item.disabled ? <CircleSlash2 size={14} /> : <CheckCircle2 size={14} />}
          </span>}>
          <div className="flex max-w-[280px] flex-col gap-1.5">
            <div className="font-medium text-text">{item.disabled ? "Delegation blocked" : "Available"}</div>
            <div>{item.isPluginAgent ? "This agent follows whole-plugin enablement." : item.disabled ? `Denied by ${item.denySources.join(", ")}.` : "No Agent(name) deny rule blocks this agent."}</div>
            {collision ? <div className="text-warn">This name is declared by {item.duplicatePaths.length + 1} files in the same scope. Claude's winner is undefined.</div> : null}
          </div>
        </Popover>
      </span>
      <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
        <OverflowMenu items={[
          { key: "open", label: selected ? "Close panel" : "Open panel", onSelect },
          ...(canToggle ? [{ key: "toggle", label: item.disabled ? "Enable" : "Disable", onSelect: onToggle }] : []),
        ]} ariaLabel={`${item.invocationName} actions`} tabIndex={focused ? 0 : -1} />
      </span>
    </div>
  );
}

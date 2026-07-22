import { useState } from "react";

export function AgentSectionHeader({ heading, count, pluginOwned, allDisabled, enableBlocked, onSetEnabled }: {
  heading: string; count: number; pluginOwned: boolean; allDisabled: boolean; enableBlocked: boolean;
  onSetEnabled: (enabled: boolean) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const label = allDisabled ? "Enable all" : "Disable all";
  return <div className="flex min-h-9 items-center gap-2 border-b border-border-subtle bg-bg-raised py-1 pl-3 pr-2 text-ui">
    <span className="font-medium text-text">{heading}</span><span className="tabular-nums text-text-faint">{count}</span><span className="ml-auto" />
    {pluginOwned ? <span className="text-xs text-text-faint">Controlled by plugin</span> : <button type="button"
      disabled={pending || (allDisabled && enableBlocked)} title={allDisabled && enableBlocked ? "A higher-precedence deny rule must be removed at its own scope." : undefined}
      onClick={() => { setPending(true); void onSetEnabled(allDisabled).catch(() => {}).finally(() => setPending(false)); }}
      className="touch-control h-7 rounded-control border border-border px-2.5 text-xs font-medium text-text-muted hover:border-border-strong hover:bg-bg-active hover:text-text disabled:cursor-not-allowed disabled:opacity-50">
      {pending ? "Applying…" : label}
    </button>}
  </div>;
}

export function ConnectionToggle({ enabled, pluginName, reason, onToggle }: {
  enabled: boolean;
  pluginName: string;
  reason?: string;
  onToggle?: () => void;
}) {
  const interactive = onToggle !== undefined && !reason;
  const action = enabled ? "Disable" : "Enable";
  return <button type="button" disabled={!interactive} aria-disabled={!interactive}
    aria-pressed={enabled} aria-label={`${action} ${pluginName} plugin`}
    title={reason ?? `${action} the entire ${pluginName} plugin`}
    onClick={interactive ? (event) => { event.stopPropagation(); onToggle(); } : undefined}
    className="touch-icon-target group flex h-4 w-7 shrink-0 items-center justify-center focus-visible:outline-none disabled:cursor-not-allowed">
    <span className={[
      "relative block h-4 w-7 rounded-full transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-focus",
      enabled ? "bg-text" : "bg-border-strong",
      interactive ? "" : "opacity-50",
    ].join(" ")}>
      <span className={[
        "absolute left-0.5 top-0.5 h-3 w-3 rounded-full transition-transform duration-150",
        enabled ? "translate-x-3 bg-bg-app" : "bg-text-muted",
      ].join(" ")} />
    </span>
  </button>;
}

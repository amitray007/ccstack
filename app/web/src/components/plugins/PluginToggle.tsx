export function PluginToggle({
  enabled,
  disabledReason,
  pending = false,
  onToggle,
}: {
  enabled: boolean;
  disabledReason?: string;
  pending?: boolean;
  onToggle?: () => void;
}) {
  const interactive = onToggle !== undefined && !disabledReason && !pending;
  return (
    <button
      type="button"
      disabled={!interactive}
      aria-disabled={!interactive}
      aria-pressed={enabled}
      aria-label={enabled ? "Disable plugin" : "Enable plugin"}
      title={disabledReason ?? (enabled ? "Disable plugin" : "Enable plugin")}
      onClick={interactive ? (event) => {
        event.stopPropagation();
        onToggle();
      } : undefined}
      className="touch-icon-target group flex h-4 w-7 shrink-0 items-center justify-center focus-visible:outline-none disabled:cursor-not-allowed"
    >
      <span
        className={[
          "relative block h-4 w-7 rounded-full transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-focus",
          enabled ? "bg-text" : "bg-border-strong",
          pending ? "opacity-50" : "",
        ].join(" ")}
      >
        <span
          className={[
            "absolute left-0.5 top-0.5 h-3 w-3 rounded-full transition-transform duration-150",
            enabled ? "translate-x-3 bg-bg-app" : "bg-text-muted",
          ].join(" ")}
        />
      </span>
    </button>
  );
}

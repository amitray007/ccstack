import type { ReactNode } from "react";

/** Chip — scope · state · effect-status (D8's "hand-roll" list). Bordered default variant
 * matches render-skills.html's `.chip`; `quiet` drops the border for secondary text-only use
 * (`.chip.quiet`); `warn` is the one place a hue (amber) appears, for genuine warnings. */
export function Chip({
  children,
  variant = "default",
  title,
}: {
  children: ReactNode;
  variant?: "default" | "quiet" | "warn" | "state";
  /** Full text for the native tooltip when the label truncates. */
  title?: string;
}) {
  // min-w-0 + truncate: a chip in a fixed-width grid column must give way rather than
  // overflow into its neighbour. Long plugin names (compound-engineering, marketing-skills)
  // are the common case, so the label ellipsizes and the full value lives in `title`.
  const base =
    "inline-flex h-5 min-w-0 items-center overflow-hidden text-ellipsis whitespace-nowrap rounded-control text-xs";
  const styles = {
    default: "border border-border px-1.5 text-text-muted",
    quiet: "px-0.5 text-text-faint",
    warn: "px-0.5 text-warn",
    // mono state chip (name-only / user-invocable-only) — render-skill-toggle.html `.chip.state`
    state: "rounded bg-bg-active px-1.5 font-mono text-[11px] text-text-muted",
  } as const;
  return (
    <span className={`${base} ${styles[variant]}`} title={title}>
      {children}
    </span>
  );
}

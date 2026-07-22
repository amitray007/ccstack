import { existsSync } from "node:fs";
import { join } from "node:path";
import { applyDiff, computeFileDiff, type ApplyResult } from "./dry-run";
import type { Diff } from "./diff";

/**
 * Commands derive their invocation name from the path below `commands/`: `dev:review` maps to
 * `commands/dev/review.md`. Keeping this resolver separate from skill CRUD prevents command
 * namespace rules from leaking into the directory-named Skills surface.
 */
export function validateCommandName(name: string): { ok: true; segments: string[] } | { ok: false; reason: string } {
  if (name.length === 0) return { ok: false, reason: "Name cannot be empty." };
  if (name.trim() !== name) return { ok: false, reason: "Name cannot have leading or trailing whitespace." };
  if (name.startsWith("/") || name.includes("/") || name.includes("\\")) {
    return { ok: false, reason: "Enter the invocation name without a leading slash; use colons for namespaces." };
  }
  const segments = name.split(":");
  if (segments.some((segment) => segment.length === 0)) {
    return { ok: false, reason: "Every namespace segment must have a name." };
  }
  if (segments.some((segment) => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment))) {
    return {
      ok: false,
      reason: "Use letters, numbers, hyphens, underscores, or dots in each namespace segment.",
    };
  }
  return { ok: true, segments };
}

export function commandPath(commandsDir: string, segments: string[]): string {
  return join(commandsDir, ...segments.slice(0, -1), `${segments.at(-1)}.md`);
}

export function commandExists(commandsDir: string, segments: string[]): boolean {
  return existsSync(commandPath(commandsDir, segments));
}

function scaffold(name: string, description: string, argumentHint: string): string {
  const fields = [
    description ? `description: ${JSON.stringify(description)}` : undefined,
    argumentHint ? `argument-hint: ${JSON.stringify(argumentHint)}` : undefined,
  ].filter((field): field is string => field !== undefined);
  const frontmatter = fields.length > 0 ? `---\n${fields.join("\n")}\n---\n\n` : "";
  return `${frontmatter}# /${name}\n\nDescribe what this command should do.\n`;
}

export function computeCreateCommandDiff(input: {
  commandsDir: string;
  name: string;
  segments: string[];
  description: string;
  argumentHint: string;
}): Diff {
  return computeFileDiff({
    path: commandPath(input.commandsDir, input.segments),
    after: scaffold(input.name, input.description, input.argumentHint),
    summary: `Create command '/${input.name}'`,
  });
}

export function applyCreateCommandDiff(diff: Diff): ApplyResult {
  return applyDiff(diff);
}

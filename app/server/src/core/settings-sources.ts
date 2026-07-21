import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { SourcedSettings } from "./effective-config";

/**
 * Builds the SourcedSettings[] the F4 effective-config engine consumes, by reading the real
 * settings.json files at each tier's documented path (settings.md §1's precedence table).
 * This is deliberately small and R1u-scoped: it does not attempt managed-settings.d/ drop-in
 * merging (settings.md §1.2) or the flagSettings tier (CLI-only, never on disk) — those are
 * out of scope for a read-only Skills screen and can be added when a unit needs them.
 */

function readJSONSettings(path: string): Record<string, unknown> | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    // A malformed settings file must not crash the read path — surface as absent rather
    // than throw (mirrors scan()'s "absence, not a crash" contract).
    return undefined;
  }
}

export interface BuildSettingsSourcesInput {
  userDir: string; // ConfigRoot.path
  projectDir?: string | undefined;
}

/** Managed settings path — macOS only today, matching scanner.ts's own managed-settings probe. */
const MANAGED_SETTINGS_PATH = "/Library/Application Support/ClaudeCode/managed-settings.json";

export function buildSettingsSources(input: BuildSettingsSourcesInput): SourcedSettings[] {
  const sources: SourcedSettings[] = [];

  const policy = readJSONSettings(MANAGED_SETTINGS_PATH);
  if (policy) sources.push({ source: "policySettings", value: policy });

  if (input.projectDir) {
    const local = readJSONSettings(join(input.projectDir, ".claude", "settings.local.json"));
    if (local) sources.push({ source: "localSettings", value: local });

    const project = readJSONSettings(join(input.projectDir, ".claude", "settings.json"));
    if (project) sources.push({ source: "projectSettings", value: project });
  }

  const user = readJSONSettings(join(input.userDir, "settings.json"));
  if (user) sources.push({ source: "userSettings", value: user });

  return sources;
}

import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listEffectivelyEnabledPlugins } from "./installed-plugins";
import type { SourcedSettings } from "./effective-config";

/**
 * installed_plugins.json is Claude Code's own bookkeeping (read-only). The load-bearing
 * detail this test proves: the `version` path segment can be "unknown" on real installs
 * (verified on the owner's machine — frontend-design@claude-plugins-official et al.), so
 * this module must read installPath directly rather than reconstruct it by globbing
 * <marketplace>/<plugin>/<version>/ — a version-guessing scanner would silently miss those.
 */
function makeFixtureUserDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ccstack-installed-plugins-"));
  mkdirSync(join(dir, "plugins"), { recursive: true });
  writeFileSync(
    join(dir, "plugins", "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "enabled-plugin@mkt": [
          { scope: "user", installPath: "/fake/enabled-plugin/unknown", version: "unknown" },
        ],
        "disabled-plugin@mkt": [
          { scope: "user", installPath: "/fake/disabled-plugin/1.0.0", version: "1.0.0" },
        ],
        "no-opinion-plugin@mkt": [
          { scope: "user", installPath: "/fake/no-opinion-plugin/1.0.0", version: "1.0.0" },
        ],
      },
    }),
  );
  return dir;
}

describe("listEffectivelyEnabledPlugins", () => {
  test("only includes plugins whose EFFECTIVE enablement is 'enabled', reading installPath verbatim", () => {
    const dir = makeFixtureUserDir();
    try {
      const sources: SourcedSettings[] = [
        {
          source: "userSettings",
          value: {
            enabledPlugins: {
              "enabled-plugin@mkt": true,
              "disabled-plugin@mkt": false,
              // no-opinion-plugin@mkt intentionally absent
            },
          },
        },
      ];
      const result = listEffectivelyEnabledPlugins(dir, sources);
      expect(result).toEqual([
        { pluginId: "enabled-plugin@mkt", installPath: "/fake/enabled-plugin/unknown" },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("absent installed_plugins.json yields empty, not a crash", () => {
    const dir = mkdtempSync(join(tmpdir(), "ccstack-no-plugins-"));
    try {
      expect(listEffectivelyEnabledPlugins(dir, [])).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

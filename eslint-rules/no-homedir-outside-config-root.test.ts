import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";
import rule from "./no-homedir-outside-config-root.js";

/**
 * Regression tests for the R3/D5 guard. The rule originally matched on the identifier
 * NAME `homedir`, so a renamed import — `import { homedir as h } from "node:os"` —
 * walked straight past it. That is the exact hole this suite pins shut: R3 is a safety
 * rule ("no module resolves the home directory itself"), and a guard with a trivial
 * bypass provides false confidence rather than protection.
 */

const linter = new Linter({ configType: "flat" });

const config = {
  files: ["**/*.ts"],
  plugins: { ccstack: { rules: { "no-homedir": rule } } },
  languageOptions: { ecmaVersion: 2023 as const, sourceType: "module" as const },
  rules: { "ccstack/no-homedir": "error" as const },
};

// Linter needs an absolute path, and the rule exempts by absolute-path suffix.
// import.meta.dir is eslint-rules/; the repo root is its parent.
const ROOT = `${import.meta.dir}/..`;

function violations(code: string, relPath = "app/server/src/some-module.ts") {
  return linter.verify(code, [config], { filename: `${ROOT}/${relPath}` });
}

describe("no-homedir-outside-config-root", () => {
  test("flags a renamed import — the original bypass", () => {
    const msgs = violations(
      `import { homedir as _hd } from "os";\nexport const p = _hd();\n`,
    );
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.message).toContain("config-root.ts");
  });

  test("flags a renamed import from node:os", () => {
    expect(
      violations(`import { homedir as h } from "node:os";\nexport const p = h();\n`),
    ).toHaveLength(1);
  });

  test("still flags a plain named import", () => {
    expect(
      violations(`import { homedir } from "node:os";\nexport const p = homedir();\n`),
    ).toHaveLength(1);
  });

  test("still flags a namespace import", () => {
    expect(
      violations(`import * as os from "node:os";\nexport const p = os.homedir();\n`),
    ).toHaveLength(1);
  });

  test("still flags process.env.HOME and USERPROFILE", () => {
    expect(violations(`export const a = process.env.HOME;\n`)).toHaveLength(1);
    expect(violations(`export const b = process.env.USERPROFILE;\n`)).toHaveLength(1);
  });

  test("DOES flag a local function named homedir — known, accepted false positive", () => {
    // The rule matches the bare name `homedir` even with no os import, so a local helper of
    // that name is flagged. Documented rather than fixed: for a safety rule, over-triggering
    // on a name nobody should reuse is the cheap failure, and the fix (full scope analysis)
    // costs more than it saves. Rename the local, or exempt the line deliberately.
    const msgs = violations(
      `function homedir() { return "/not/node"; }\nexport const p = homedir();\n`,
    );
    expect(msgs).toHaveLength(1);
  });

  test("exempts the ConfigRoot resolver itself", () => {
    const msgs = violations(
      `import { homedir } from "node:os";\nexport const p = homedir();\n`,
      "app/server/src/core/config-root.ts",
    );
    expect(msgs).toHaveLength(0);
  });
});

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildEffectiveMemory, stripBlockComments, truncateAutoMemory } from "./effective-memory";
import { buildSettingsSources } from "./settings-sources";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-effective-memory-"));
  roots.push(root);
  const userDir = join(root, "home", ".claude");
  const projectDir = join(root, "repo");
  const nestedDir = join(projectDir, "packages", "web");
  mkdirSync(join(projectDir, ".git"), { recursive: true });
  mkdirSync(join(userDir, "rules"), { recursive: true });
  mkdirSync(join(projectDir, ".claude", "rules"), { recursive: true });
  mkdirSync(nestedDir, { recursive: true });
  return { root, userDir, projectDir, nestedDir };
}

function write(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

describe("effective memory assembly", () => {
  test("orders startup blocks, separates conditional rules, strips comments, and honors exclusions", () => {
    const { userDir, projectDir, nestedDir } = fixture();
    write(join(userDir, "CLAUDE.md"), "# Global\n");
    write(join(userDir, "rules", "always.md"), "# Always\n");
    write(join(projectDir, "CLAUDE.md"), "# Root\n<!-- hidden -->\nvisible\n");
    write(join(projectDir, ".claude", "rules", "conditional.md"), "---\npaths:\n  - src/**\n---\n# Conditional\n");
    write(join(nestedDir, "CLAUDE.local.md"), "# Local\n");
    write(join(projectDir, ".claude", "settings.json"), JSON.stringify({
      claudeMdExcludes: [join(userDir, "rules", "always.md")],
    }));

    const settingsSources = buildSettingsSources({ userDir, projectDir });
    const preview = buildEffectiveMemory({
      userDir,
      projectDir,
      directory: "packages/web",
      settingsSources,
    });

    expect(preview.startup.map((block) => block.label)).toEqual([
      "Global instructions",
      "Project instructions",
      "Local ancestor instructions",
    ]);
    expect(preview.onDemand).toHaveLength(1);
    expect(preview.onDemand[0]?.conditionalPaths).toEqual(["src/**"]);
    expect(preview.startup[1]?.content).toBe("# Root\n\nvisible");
    expect(preview.excluded).toEqual([{
      path: join(userDir, "rules", "always.md"),
      pattern: join(userDir, "rules", "always.md"),
    }]);
    expect(preview.projectRoot).toBe(realpathSync(projectDir));
  });

  test("surfaces a declined external-import approval and leaves the import unloaded", () => {
    const { root, userDir, projectDir } = fixture();
    write(join(projectDir, "CLAUDE.md"), "@../shared.md\n");
    write(join(root, "shared.md"), "external guidance\n");
    write(join(root, "home", ".claude.json"), JSON.stringify({
      projects: {
        [projectDir]: {
          hasClaudeMdExternalIncludesApproved: false,
          hasClaudeMdExternalIncludesWarningShown: true,
        },
      },
    }));

    const preview = buildEffectiveMemory({
      userDir,
      projectDir,
      settingsSources: buildSettingsSources({ userDir, projectDir }),
    });

    expect(preview.approval.state).toBe("declined");
    expect(preview.startup[0]?.content).toBe("@../shared.md");
    expect(preview.startup[0]?.diagnostics[0]?.code).toBe("external-unapproved");
  });

  test("refuses to inspect outside the selected project", () => {
    const { userDir, projectDir } = fixture();
    expect(() => buildEffectiveMemory({
      userDir,
      projectDir,
      directory: "..",
      settingsSources: [],
    })).toThrow("must stay inside");
  });
});

describe("effective memory transforms", () => {
  test("preserves HTML comments inside code fences", () => {
    expect(stripBlockComments("visible<!-- gone -->\n```\n<!-- kept -->\n```\n"))
      .toBe("visible\n```\n<!-- kept -->\n```\n");
  });

  test("cuts auto memory at 200 lines", () => {
    const cut = truncateAutoMemory(Array.from({ length: 201 }, (_, index) => `line ${index}`).join("\n"));
    expect(cut.truncated).toBe(true);
    expect(cut.content.split("\n")).toHaveLength(200);
  });
});

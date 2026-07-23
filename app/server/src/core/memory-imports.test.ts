import {
  afterEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  MEMORY_IMPORT_MAX_DEPTH,
  resolveMemoryImports,
} from "./memory-imports";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

function fixtureRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "ccstack-memory-imports-"));
  roots.push(root);
  return root;
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

describe("resolveMemoryImports", () => {
  test("resolves relative imports against each containing file, depth-first", () => {
    const root = fixtureRoot();
    write(join(root, "CLAUDE.md"), "root\n@parts/first.md\nend");
    write(join(root, "parts", "first.md"), "first\n@nested/second.md");
    write(join(root, "parts", "nested", "second.md"), "second");

    const result = resolveMemoryImports({
      path: join(root, "CLAUDE.md"),
      homeDir: join(root, "home"),
    });

    expect(result.source).toBe("root\n@parts/first.md\nend");
    expect(result.expanded).toBe("root\nfirst\nsecond\nend");
    expect(result.imports.map((entry) => ({
      requestedPath: entry.requestedPath,
      depth: entry.depth,
      status: entry.status,
    }))).toEqual([
      { requestedPath: "parts/first.md", depth: 1, status: "expanded" },
      { requestedPath: "nested/second.md", depth: 2, status: "expanded" },
    ]);
    expect(result.diagnostics).toEqual([]);
  });

  test("resolves absolute imports and records the raw occurrence provenance", () => {
    const root = fixtureRoot();
    const importedPath = join(root, "elsewhere", "absolute.md");
    write(join(root, "CLAUDE.md"), `before @${importedPath} after`);
    write(importedPath, "absolute");

    const result = resolveMemoryImports({
      path: join(root, "CLAUDE.md"),
      homeDir: join(root, "home"),
    });

    expect(result.expanded).toBe("before absolute after");
    expect(result.imports).toEqual([expect.objectContaining({
      sourcePath: join(root, "CLAUDE.md"),
      raw: `@${importedPath}`,
      requestedPath: importedPath,
      targetPath: importedPath,
      depth: 1,
      status: "expanded",
    })]);
  });

  test("records but does not read an external import before project approval", () => {
    const root = fixtureRoot();
    const projectRoot = join(root, "project");
    write(join(projectRoot, "CLAUDE.md"), "@../private.md");
    write(join(root, "private.md"), "must stay gated");

    const result = resolveMemoryImports({
      path: join(projectRoot, "CLAUDE.md"),
      homeDir: join(root, "home"),
      projectRoot,
      externalImportsApproved: false,
    });

    expect(result.expanded).toBe("@../private.md");
    expect(result.imports).toEqual([expect.objectContaining({
      targetPath: join(root, "private.md"),
      status: "external-unapproved",
      external: true,
    })]);
    expect(result.diagnostics[0]?.code).toBe("external-unapproved");
  });

  test("uses the injected home directory for tilde imports", () => {
    const root = fixtureRoot();
    const homeDir = join(root, "synthetic-home");
    write(join(root, "CLAUDE.md"), "@~/.claude/shared.md");
    write(join(homeDir, ".claude", "shared.md"), "home instructions");

    const result = resolveMemoryImports({
      path: join(root, "CLAUDE.md"),
      homeDir,
    });

    expect(result.expanded).toBe("home instructions");
    expect(result.imports[0]?.targetPath).toBe(
      join(homeDir, ".claude", "shared.md"),
    );
  });

  test("allows four import hops and preserves the fifth-hop token", () => {
    const root = fixtureRoot();
    for (let depth = 0; depth <= MEMORY_IMPORT_MAX_DEPTH; depth += 1) {
      const content = `depth-${depth}\n@depth-${depth + 1}.md`;
      write(join(root, `depth-${depth}.md`), content);
    }
    write(join(root, `depth-${MEMORY_IMPORT_MAX_DEPTH + 1}.md`), "too deep");

    const result = resolveMemoryImports({
      path: join(root, "depth-0.md"),
      homeDir: join(root, "home"),
    });

    expect(result.expanded).toContain(`depth-${MEMORY_IMPORT_MAX_DEPTH}`);
    expect(result.expanded).toContain(`@depth-${MEMORY_IMPORT_MAX_DEPTH + 1}.md`);
    expect(result.expanded).not.toContain("too deep");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: "depth-limit",
      depth: MEMORY_IMPORT_MAX_DEPTH + 1,
    }));
  });

  test("detects active-stack cycles through real paths and preserves the token", () => {
    const root = fixtureRoot();
    write(join(root, "CLAUDE.md"), "@a.md");
    write(join(root, "a.md"), "a\n@alias-to-root.md");
    symlinkSync(join(root, "CLAUDE.md"), join(root, "alias-to-root.md"));

    const result = resolveMemoryImports({
      path: join(root, "CLAUDE.md"),
      homeDir: join(root, "home"),
    });

    expect(result.expanded).toBe("a\n@alias-to-root.md");
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: "cycle",
      requestedPath: "alias-to-root.md",
    }));
  });

  test("allows the same file in separate non-cyclic branches", () => {
    const root = fixtureRoot();
    write(join(root, "CLAUDE.md"), "@left.md\n@right.md");
    write(join(root, "left.md"), "left:@shared.md");
    write(join(root, "right.md"), "right:@shared.md");
    write(join(root, "shared.md"), "shared");

    const result = resolveMemoryImports({
      path: join(root, "CLAUDE.md"),
      homeDir: join(root, "home"),
    });

    expect(result.expanded).toBe("left:shared\nright:shared");
    expect(result.imports.filter((entry) =>
      entry.requestedPath === "shared.md"
      && entry.status === "expanded")).toHaveLength(2);
    expect(result.diagnostics).toEqual([]);
  });

  test("skips fenced code, inline code spans, and email-like tokens", () => {
    const root = fixtureRoot();
    write(
      join(root, "CLAUDE.md"),
      [
        "`@inline.md` and ``code ` @wide.md``",
        "`multi-line",
        "@multi-line.md`",
        "```md",
        "@fenced.md",
        "```",
        "~~~",
        "@tilde-fenced.md",
        "~~~",
        "Contact person@example.com or <ops@example.org>.",
        "Load @real.md.",
      ].join("\n"),
    );
    write(join(root, "real.md"), "resolved");

    const result = resolveMemoryImports({
      path: join(root, "CLAUDE.md"),
      homeDir: join(root, "home"),
    });

    expect(result.expanded).toContain("`@inline.md`");
    expect(result.expanded).toContain("@fenced.md");
    expect(result.expanded).toContain("@tilde-fenced.md");
    expect(result.expanded).toContain("person@example.com");
    expect(result.expanded).toContain("ops@example.org");
    expect(result.expanded).toContain("Load resolved.");
    expect(result.imports).toHaveLength(1);
  });

  test("preserves missing and unreadable imports with diagnostics", () => {
    const root = fixtureRoot();
    write(join(root, "CLAUDE.md"), "@missing.md\n@directory");
    mkdirSync(join(root, "directory"));

    const result = resolveMemoryImports({
      path: join(root, "CLAUDE.md"),
      homeDir: join(root, "home"),
    });

    expect(result.expanded).toBe("@missing.md\n@directory");
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "missing",
      "unreadable",
    ]);
  });

  test("reports a permission-denied import when the platform enforces file modes", () => {
    const root = fixtureRoot();
    const deniedPath = join(root, "denied.md");
    write(join(root, "CLAUDE.md"), "@denied.md");
    write(deniedPath, "secret");
    chmodSync(deniedPath, 0o000);

    try {
      const result = resolveMemoryImports({
        path: join(root, "CLAUDE.md"),
        homeDir: join(root, "home"),
      });
      if (result.expanded === "@denied.md") {
        expect(result.diagnostics).toContainEqual(expect.objectContaining({
          code: "unreadable",
        }));
      } else {
        // Some CI environments run as root and can read mode-000 files.
        expect(result.expanded).toBe("secret");
      }
    } finally {
      chmodSync(deniedPath, 0o600);
    }
  });
});

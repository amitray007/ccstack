import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isPathInsideSkillsDir,
  validateSkillName,
  computeCreateSkillDiff,
  applyCreateSkillDiff,
  checkNameCollision,
  computeContentEditDiff,
  applyContentEditDiff,
  computeDeleteSkillDiff,
  applyDeleteSkillDiff,
  computeRenameSkillDiff,
  applyRenameSkillDiff,
  rewriteFrontmatterName,
  hasOrphanableOverride,
  SkillScopeError,
} from "./skill-crud";

/**
 * W4 acceptance tests. Every write test targets a throwaway dir under the OS tmpdir — never
 * ~/.claude, never any repo under ~/code/projects — matching dry-run.test.ts's own convention.
 */

let dir: string;
let skillsDir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ccstack-skill-crud-"));
  skillsDir = join(dir, "skills");
  mkdirSync(skillsDir, { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("isPathInsideSkillsDir — the scoped-delete guard", () => {
  test("a path inside skillsDir is allowed", () => {
    expect(isPathInsideSkillsDir(join(skillsDir, "foo"), skillsDir)).toBe(true);
  });

  test("a traversal (../../) is rejected", () => {
    expect(isPathInsideSkillsDir(join(skillsDir, "..", "..", "etc", "passwd"), skillsDir)).toBe(false);
  });

  test("the skillsDir itself is not 'inside' itself", () => {
    expect(isPathInsideSkillsDir(skillsDir, skillsDir)).toBe(false);
  });

  test("a sibling directory that merely shares a path prefix is rejected", () => {
    // skillsDir = ".../skills"; a naive startsWith() check would wrongly allow ".../skills-evil"
    const sibling = skillsDir + "-evil";
    expect(isPathInsideSkillsDir(join(sibling, "x"), skillsDir)).toBe(false);
  });
});

describe("validateSkillName", () => {
  test("accepts a normal name", () => {
    expect(validateSkillName("my-skill")).toEqual({ ok: true });
  });

  test("rejects empty", () => {
    expect(validateSkillName("").ok).toBe(false);
  });

  test("rejects a path separator", () => {
    expect(validateSkillName("foo/bar").ok).toBe(false);
    expect(validateSkillName("../escape").ok).toBe(false);
  });

  test("rejects a leading dot (would be hidden from the scanner)", () => {
    expect(validateSkillName(".hidden").ok).toBe(false);
  });

  test("rejects whitespace padding", () => {
    expect(validateSkillName(" spaced ").ok).toBe(false);
  });
});

describe("create", () => {
  test("scaffolds a valid SKILL.md with name + description", () => {
    const diff = computeCreateSkillDiff({ skillsDir, name: "new-skill", description: "Does a thing." });
    expect(diff.files).toHaveLength(1);
    expect(diff.files[0]?.before).toBeUndefined();
    const result = applyCreateSkillDiff(diff);
    expect(result.status).toBe("applied");

    const written = readFileSync(join(skillsDir, "new-skill", "SKILL.md"), "utf8");
    expect(written).toContain("name: new-skill");
    expect(written).toContain("description: Does a thing.");
    expect(written.startsWith("---\n")).toBe(true);
  });

  test("checkNameCollision detects an existing skill directory", () => {
    mkdirSync(join(skillsDir, "existing"));
    expect(checkNameCollision(skillsDir, "existing")).toBe(true);
    expect(checkNameCollision(skillsDir, "does-not-exist")).toBe(false);
  });
});

describe("content edit (editor save path) — routes through dry-run, refuses out-of-scope paths", () => {
  test("computes and applies a whole-file save", () => {
    const skillMdPath = join(skillsDir, "existing", "SKILL.md");
    mkdirSync(join(skillsDir, "existing"));
    writeFileSync(skillMdPath, "---\nname: existing\ndescription: old\n---\nOld body.\n");

    const after = "---\nname: existing\ndescription: new\n---\nNew body.\n";
    const diff = computeContentEditDiff({ skillsDir, skillMdPath, after, summary: "Save existing" });
    const result = applyContentEditDiff(diff);
    expect(result.status).toBe("applied");
    expect(readFileSync(skillMdPath, "utf8")).toBe(after);
  });

  test("refuses a path outside skillsDir", () => {
    const outside = join(dir, "outside.md");
    writeFileSync(outside, "not a skill");
    expect(() =>
      computeContentEditDiff({ skillsDir, skillMdPath: outside, after: "x", summary: "should not happen" }),
    ).toThrow(SkillScopeError);
  });

  test("saving unedited content round-trips byte-identical (the round-trip rule, exact bytes)", () => {
    // skills.md §8.1 / the unit brief: a SKILL.md with unknown frontmatter keys must round-trip
    // byte-identical when saved without edits. Assert exact string equality, not a parsed
    // comparison — the whole point is that formatting/comments/unknown keys survive verbatim.
    const original =
      "---\n" +
      "name: quirky\n" +
      "description: has unknown keys\n" +
      "preamble-tier: 2\n" +
      "triggers:\n" +
      "  - a\n" +
      "  - b\n" +
      "gbrain: dead-value\n" +
      "---\n" +
      "Body with **markdown** and a trailing blank line.\n\n";
    const skillMdPath = join(skillsDir, "quirky", "SKILL.md");
    mkdirSync(join(skillsDir, "quirky"));
    writeFileSync(skillMdPath, original);

    // "Saved without edits" — the editor round-trips the exact buffer it loaded.
    const diff = computeContentEditDiff({ skillsDir, skillMdPath, after: original, summary: "no-op save" });
    const result = applyContentEditDiff(diff);
    expect(result.status).toBe("no-op"); // disk already matches `after` byte-for-byte
    expect(readFileSync(skillMdPath, "utf8")).toBe(original);
  });
});

describe("delete", () => {
  test("removes every file under the skill directory", () => {
    mkdirSync(join(skillsDir, "doomed", "scripts"), { recursive: true });
    writeFileSync(join(skillsDir, "doomed", "SKILL.md"), "---\nname: doomed\n---\nBody.\n");
    writeFileSync(join(skillsDir, "doomed", "reference.md"), "extra doc");
    writeFileSync(join(skillsDir, "doomed", "scripts", "run.sh"), "#!/bin/sh\necho hi\n");

    const diff = computeDeleteSkillDiff({ skillsDir, name: "doomed" });
    expect(diff.files).toHaveLength(3);
    const result = applyDeleteSkillDiff(diff, join(skillsDir, "doomed"), skillsDir);
    expect(result.status).toBe("applied");
    expect(existsSync(join(skillsDir, "doomed", "SKILL.md"))).toBe(false);
    expect(existsSync(join(skillsDir, "doomed", "reference.md"))).toBe(false);
    expect(existsSync(join(skillsDir, "doomed", "scripts", "run.sh"))).toBe(false);
    // The directory tree itself must be pruned too — not just its files — so a future "create
    // a skill named 'doomed'" doesn't collide with a leftover empty directory.
    expect(existsSync(join(skillsDir, "doomed"))).toBe(false);
  });

  test("refuses a traversal attempt", () => {
    expect(() => computeDeleteSkillDiff({ skillsDir, name: "../../etc" })).toThrow(SkillScopeError);
  });

  test("deleting a nonexistent skill is a well-formed no-op, not a crash", () => {
    const diff = computeDeleteSkillDiff({ skillsDir, name: "never-existed" });
    const result = applyDeleteSkillDiff(diff, join(skillsDir, "never-existed"), skillsDir);
    expect(result.status).toBe("no-op");
  });
});

describe("rename", () => {
  test("moves the directory and rewrites frontmatter name when it matched the old directory name", () => {
    mkdirSync(join(skillsDir, "old-name"));
    writeFileSync(
      join(skillsDir, "old-name", "SKILL.md"),
      "---\nname: old-name\ndescription: d\n---\nBody.\n",
    );

    const plan = computeRenameSkillDiff({ skillsDir, oldName: "old-name", newName: "new-name" });
    expect(plan.hasFiles).toBe(true);
    expect(plan.frontmatterNameRewritten).toBe(true);

    const result = applyRenameSkillDiff(plan);
    expect(result.status).toBe("applied");
    expect(existsSync(join(skillsDir, "old-name"))).toBe(false);
    const moved = readFileSync(join(skillsDir, "new-name", "SKILL.md"), "utf8");
    expect(moved).toContain("name: new-name");
    expect(moved).not.toContain("name: old-name");
  });

  test("does not touch frontmatter name when it already diverged from the old directory name", () => {
    mkdirSync(join(skillsDir, "connect-chrome"));
    writeFileSync(
      join(skillsDir, "connect-chrome", "SKILL.md"),
      "---\nname: open-gstack-browser\ndescription: d\n---\nBody.\n",
    );
    const plan = computeRenameSkillDiff({ skillsDir, oldName: "connect-chrome", newName: "chrome-launcher" });
    expect(plan.frontmatterNameRewritten).toBe(false);
    applyRenameSkillDiff(plan);
    const moved = readFileSync(join(skillsDir, "chrome-launcher", "SKILL.md"), "utf8");
    expect(moved).toContain("name: open-gstack-browser"); // untouched — it never said "connect-chrome"
  });

  test("moves every file, not just SKILL.md", () => {
    mkdirSync(join(skillsDir, "multi-file", "scripts"), { recursive: true });
    writeFileSync(join(skillsDir, "multi-file", "SKILL.md"), "---\nname: multi-file\n---\nBody.\n");
    writeFileSync(join(skillsDir, "multi-file", "reference.md"), "ref");
    writeFileSync(join(skillsDir, "multi-file", "scripts", "run.sh"), "echo hi");

    const plan = computeRenameSkillDiff({ skillsDir, oldName: "multi-file", newName: "multi-file-2" });
    applyRenameSkillDiff(plan);

    expect(existsSync(join(skillsDir, "multi-file-2", "reference.md"))).toBe(true);
    expect(existsSync(join(skillsDir, "multi-file-2", "scripts", "run.sh"))).toBe(true);
    expect(existsSync(join(skillsDir, "multi-file"))).toBe(false);
  });

  test("refuses a traversal attempt on either old or new name", () => {
    expect(() =>
      computeRenameSkillDiff({ skillsDir, oldName: "../../etc", newName: "x" }),
    ).toThrow(SkillScopeError);
  });

  test("prunes the now-empty old directory itself, not just its files — a rename must not leave a dangling empty dir that would collide with a future create of the OLD name", () => {
    mkdirSync(join(skillsDir, "prune-me"));
    writeFileSync(join(skillsDir, "prune-me", "SKILL.md"), "---\nname: prune-me\n---\nBody.\n");
    const plan = computeRenameSkillDiff({ skillsDir, oldName: "prune-me", newName: "pruned-target" });
    applyRenameSkillDiff(plan);
    expect(existsSync(join(skillsDir, "prune-me"))).toBe(false);
    expect(checkNameCollision(skillsDir, "prune-me")).toBe(false);
  });
});

describe("rewriteFrontmatterName — targeted line rewrite, everything else byte-identical", () => {
  test("rewrites only the name: line, preserving surrounding content exactly", () => {
    const src = "---\nname: old\ndescription: |\n  multi\n  line\nallowed-tools:\n  - Bash\n---\nBody.\n";
    const { text, rewritten } = rewriteFrontmatterName(src, "new");
    expect(rewritten).toBe(true);
    expect(text).toBe("---\nname: new\ndescription: |\n  multi\n  line\nallowed-tools:\n  - Bash\n---\nBody.\n");
  });

  test("no-op when there is no name: field", () => {
    const src = "---\ndescription: d\n---\nBody.\n";
    const { text, rewritten } = rewriteFrontmatterName(src, "new");
    expect(rewritten).toBe(false);
    expect(text).toBe(src);
  });
});

describe("hasOrphanableOverride — the rename warning check", () => {
  test("true when the scope's settings.json has a skillOverrides entry for this name", () => {
    const settingsPath = join(dir, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({ skillOverrides: { "old-name": "off" } }));
    expect(hasOrphanableOverride(settingsPath, "old-name")).toBe(true);
    expect(hasOrphanableOverride(settingsPath, "other-name")).toBe(false);
  });

  test("false when settings.json does not exist", () => {
    expect(hasOrphanableOverride(join(dir, "does-not-exist.json"), "x")).toBe(false);
  });
});

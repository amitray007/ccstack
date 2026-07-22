import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  applyCreateCommandDiff,
  commandPath,
  computeCreateCommandDiff,
  validateCommandName,
} from "./command-crud";

describe("command creation", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  test("maps colon namespaces to nested command files", () => {
    const validation = validateCommandName("dev:pr-sweep");
    expect(validation).toEqual({ ok: true, segments: ["dev", "pr-sweep"] });
    if (!validation.ok) throw new Error("expected valid command");
    expect(commandPath("/tmp/commands", validation.segments)).toBe("/tmp/commands/dev/pr-sweep.md");
  });

  test("rejects slash paths and empty namespace segments", () => {
    expect(validateCommandName("/deploy").ok).toBe(false);
    expect(validateCommandName("dev/review").ok).toBe(false);
    expect(validateCommandName("dev::review").ok).toBe(false);
  });

  test("scaffolds optional frontmatter through the shared diff engine", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-command-create-"));
    dirs.push(root);
    const commandsDir = join(root, "commands");
    const validation = validateCommandName("ops:deploy");
    if (!validation.ok) throw new Error("expected valid command");
    const diff = computeCreateCommandDiff({
      commandsDir,
      name: "ops:deploy",
      segments: validation.segments,
      description: "Deploy safely: with checks",
      argumentHint: "[environment]",
    });
    expect(diff.files[0]?.before).toBeUndefined();
    applyCreateCommandDiff(diff);
    expect(readFileSync(join(commandsDir, "ops/deploy.md"), "utf8")).toContain(
      'description: "Deploy safely: with checks"',
    );
  });
});

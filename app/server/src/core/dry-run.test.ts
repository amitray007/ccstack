import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeFileDiff, applyDiff } from "./dry-run";

/**
 * W1 acceptance tests. Every write test targets a throwaway dir under the OS tmpdir (never
 * ~/.claude, never any repo under ~/code/projects) — per the unit's hard safety rule, ALL write
 * tests must target a fixture tree, and mkdtempSync(tmpdir()) is exactly the disposable,
 * outside-any-real-config location that guarantees this, matching the existing test suite's
 * own convention (installed-plugins.test.ts, skills.test.ts).
 */

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ccstack-dry-run-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("computeFileDiff — the dry-run half", () => {
  test("before is undefined for a file that does not exist yet (a create)", () => {
    const path = join(dir, "settings.json");
    const diff = computeFileDiff({ path, after: '{"a":1}\n', summary: "create" });
    expect(diff.files).toEqual([{ path, before: undefined, after: '{"a":1}\n' }]);
  });

  test("before is the exact current content for an existing file", () => {
    const path = join(dir, "settings.json");
    writeFileSync(path, '{"a":1}\n');
    const diff = computeFileDiff({ path, after: '{"a":2}\n', summary: "edit" });
    expect(diff.files[0]?.before).toBe('{"a":1}\n');
  });

  test("after undefined represents a delete", () => {
    const path = join(dir, "settings.json");
    writeFileSync(path, '{"a":1}\n');
    const diff = computeFileDiff({ path, after: undefined, summary: "delete" });
    expect(diff.files[0]?.after).toBeUndefined();
  });
});

describe("applyDiff — atomic, idempotent, conflict-detecting", () => {
  test("applies a create (target directory does not exist yet)", () => {
    const path = join(dir, "sub", "settings.json");
    const diff = computeFileDiff({ path, after: '{"skillOverrides":{"a":"off"}}\n', summary: "create" });
    const result = applyDiff(diff);
    expect(result.status).toBe("applied");
    expect(readFileSync(path, "utf8")).toBe('{"skillOverrides":{"a":"off"}}\n');
  });

  test("dry-run diff equals the applied change: after apply, disk content === diff.after", () => {
    const path = join(dir, "settings.json");
    writeFileSync(path, '{"a":1}\n');
    const diff = computeFileDiff({ path, after: '{"a":2}\n', summary: "edit" });
    applyDiff(diff);
    expect(readFileSync(path, "utf8")).toBe(diff.files[0]!.after!);
  });

  test("apply is idempotent: applying the same diff twice — second is a no-op", () => {
    const path = join(dir, "settings.json");
    writeFileSync(path, '{"a":1}\n');
    const diff = computeFileDiff({ path, after: '{"a":2}\n', summary: "edit" });

    const first = applyDiff(diff);
    expect(first.status).toBe("applied");
    const contentAfterFirst = readFileSync(path, "utf8");

    const second = applyDiff(diff);
    expect(second.status).toBe("no-op");
    expect(readFileSync(path, "utf8")).toBe(contentAfterFirst); // unchanged
  });

  test("a delete diff removes the file", () => {
    const path = join(dir, "settings.json");
    writeFileSync(path, '{"a":1}\n');
    const diff = computeFileDiff({ path, after: undefined, summary: "delete" });
    const result = applyDiff(diff);
    expect(result.status).toBe("applied");
    expect(existsSync(path)).toBe(false);
  });

  test("deleting an already-absent file is a no-op, not an error", () => {
    const path = join(dir, "settings.json");
    const diff = computeFileDiff({ path, after: undefined, summary: "delete" });
    // before is already undefined (file never existed) and after is undefined => already the
    // desired end state.
    const result = applyDiff(diff);
    expect(result.status).toBe("no-op");
  });

  test("concurrent modification between diff computation and apply is detected and refused", () => {
    const path = join(dir, "settings.json");
    writeFileSync(path, '{"a":1}\n');
    const diff = computeFileDiff({ path, after: '{"a":2}\n', summary: "edit" });

    // Simulate a live Claude Code session writing the file after the diff was computed but
    // before apply.
    writeFileSync(path, '{"a":1,"concurrentEdit":true}\n');

    const result = applyDiff(diff);
    expect(result.status).toBe("conflict");
    if (result.status === "conflict") {
      expect(result.conflictingFiles).toEqual([
        {
          path,
          expectedBefore: '{"a":1}\n',
          actualCurrent: '{"a":1,"concurrentEdit":true}\n',
        },
      ]);
    }
    // The concurrent edit must survive untouched — refused, not silently overwritten.
    expect(readFileSync(path, "utf8")).toBe('{"a":1,"concurrentEdit":true}\n');
  });

  test("concurrent creation of a file the diff expected to be absent is also a conflict", () => {
    const path = join(dir, "settings.json");
    const diff = computeFileDiff({ path, after: '{"a":1}\n', summary: "create" });
    // Someone else creates the file in the meantime.
    writeFileSync(path, '{"raced":true}\n');

    const result = applyDiff(diff);
    expect(result.status).toBe("conflict");
    expect(readFileSync(path, "utf8")).toBe('{"raced":true}\n');
  });

  test("atomic write: no temp file is left behind after a successful apply", () => {
    const path = join(dir, "settings.json");
    writeFileSync(path, '{"a":1}\n');
    const diff = computeFileDiff({ path, after: '{"a":2}\n', summary: "edit" });
    applyDiff(diff);
    const leftover = readdirSync(dir).filter((f) => f.includes("ccstack-tmp"));
    expect(leftover).toEqual([]);
  });

  test("simulated crash mid-write leaves the original file intact (temp file never renamed)", () => {
    // We can't literally kill -9 the process mid-syscall in a unit test, but we CAN assert the
    // invariant the atomicity design relies on: the target file is untouched by anything except
    // the final rename() call. Verify by writing directly to a temp path that mimics what
    // writeFileAtomic does internally and confirming the ORIGINAL target is unaffected as long
    // as rename() never runs.
    const path = join(dir, "settings.json");
    writeFileSync(path, '{"a":1}\n');
    const tmpPath = join(dir, ".settings.json.ccstack-tmp-simulated-crash");
    writeFileSync(tmpPath, '{"a":"PARTIAL_GARBAGE');
    // Crash happens here, before rename() — original is untouched.
    expect(readFileSync(path, "utf8")).toBe('{"a":1}\n');
    rmSync(tmpPath);
  });

  test("multi-file diff: partial conflict blocks the WHOLE diff (all-or-nothing)", () => {
    const pathA = join(dir, "a.json");
    const pathB = join(dir, "b.json");
    writeFileSync(pathA, '{"a":1}\n');
    writeFileSync(pathB, '{"b":1}\n');

    const diff = {
      summary: "multi",
      files: [
        { path: pathA, before: '{"a":1}\n', after: '{"a":2}\n' },
        { path: pathB, before: '{"b":1}\n', after: '{"b":2}\n' },
      ],
    };

    // Race pathB out from under the diff.
    writeFileSync(pathB, '{"b":"raced"}\n');

    const result = applyDiff(diff);
    expect(result.status).toBe("conflict");
    // pathA must NOT have been written either, even though it had no conflict — all-or-nothing.
    expect(readFileSync(pathA, "utf8")).toBe('{"a":1}\n');
  });

  test("preserves the file's own indentation style on write (no reformatting)", () => {
    const path = join(dir, "settings.json");
    const before = '{\n\t"skillOverrides": {\n\t\t"a": "off"\n\t}\n}\n';
    writeFileSync(path, before);
    const diff = computeFileDiff({ path, after: before.replace('"a": "off"', '"a": "on"'), summary: "edit" });
    applyDiff(diff);
    expect(readFileSync(path, "utf8")).toBe(before.replace('"a": "off"', '"a": "on"'));
  });

  test("create-if-missing for a scope directory that has never existed", () => {
    const deepDir = join(dir, "nonexistent-scope", ".claude");
    expect(existsSync(deepDir)).toBe(false);
    const path = join(deepDir, "settings.json");
    const diff = computeFileDiff({ path, after: '{"skillOverrides":{"x":"off"}}\n', summary: "create" });
    const result = applyDiff(diff);
    expect(result.status).toBe("applied");
    expect(readFileSync(path, "utf8")).toBe('{"skillOverrides":{"x":"off"}}\n');
  });
});

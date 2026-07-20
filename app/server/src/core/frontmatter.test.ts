import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseFrontmatter, reserialize, frontmatterToJS } from "./frontmatter";

const FIXTURE_DIR = resolve(import.meta.dirname, "../../../../fixtures/roundtrip");

function fixtureFiles(): string[] {
  return readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort();
}

describe("frontmatter round-trip — byte-identical (skills.md §8.1)", () => {
  const files = fixtureFiles();

  // Guard against the exact false-negative class called out in merge-semantics-tests.md
  // §2's method note ("assert the fixture, not just the outcome") — a heredoc or Write-tool
  // normalization could silently rewrite a fixture out from under this test. Assert the
  // fixture set itself before trusting any round-trip result.
  test("fixture directory contains the expected corpus (assert the fixture, not just the outcome)", () => {
    expect(files).toEqual([
      "blank-line-before-fence.md",
      "block-scalar-dead-keys.md",
      "block-scalar-xml.md",
      "crlf.md",
      "nested-hooks.md",
      "no-frontmatter.md",
      "quoted-description-collision-a.md",
      "quoted-description-collision-b.md",
    ]);
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    test(`${file} reserializes byte-identical`, () => {
      const raw = readFileSync(resolve(FIXTURE_DIR, file), "utf8");
      const parsed = parseFrontmatter(raw);
      const out = reserialize(parsed, raw);
      expect(out).toBe(raw);
    });
  }

  test("no-frontmatter.md is flagged as missing frontmatter, not an error", () => {
    const raw = readFileSync(resolve(FIXTURE_DIR, "no-frontmatter.md"), "utf8");
    const parsed = parseFrontmatter(raw);
    expect(parsed.missingFrontmatter).toBe(true);
    expect(parsed.hasFrontmatter).toBe(false);
    expect(parsed.body).toBe(raw);
  });

  test("crlf.md is detected as CRLF and preserves it on reserialize", () => {
    const raw = readFileSync(resolve(FIXTURE_DIR, "crlf.md"), "utf8");
    const parsed = parseFrontmatter(raw);
    expect(parsed.lineEnding).toBe("\r\n");
    expect(parsed.hasFrontmatter).toBe(true);
    expect(reserialize(parsed, raw)).toBe(raw);
  });

  test("block-scalar-dead-keys.md preserves the | block scalar and inert third-party keys", () => {
    const raw = readFileSync(resolve(FIXTURE_DIR, "block-scalar-dead-keys.md"), "utf8");
    const parsed = parseFrontmatter(raw);
    const js = frontmatterToJS(parsed);
    expect(js?.["preamble-tier"]).toBe(3);
    expect(js?.["benefits-from"]).toEqual(["office-hours"]);
    expect((js?.description as string).includes("\n")).toBe(true); // multi-line survived
    expect(reserialize(parsed, raw)).toBe(raw);
  });

  test("nested-hooks.md preserves the 3-level-deep hooks structure", () => {
    const raw = readFileSync(resolve(FIXTURE_DIR, "nested-hooks.md"), "utf8");
    const parsed = parseFrontmatter(raw);
    const js = frontmatterToJS(parsed) as {
      hooks: { PreToolUse: { hooks: { command: string }[] }[] };
    };
    expect(js.hooks.PreToolUse[0]?.hooks[0]?.command).toContain("check-careful.sh");
    expect(reserialize(parsed, raw)).toBe(raw);
  });

  test("mutated:true reserializes a genuine edit through the yaml Document tree", () => {
    const raw = readFileSync(resolve(FIXTURE_DIR, "quoted-description-collision-a.md"), "utf8");
    const parsed = parseFrontmatter(raw);
    parsed.frontmatterDoc?.set("model", "opus");
    const out = reserialize(parsed, raw, { mutated: true });
    expect(out).toContain("model: opus");
    expect(out).not.toBe(raw);
    // body (everything after the closing fence) must be untouched by a frontmatter-only edit
    expect(out.endsWith(parsed.body)).toBe(true);
  });

  test("collision fixtures a/b share name but differ in description (agents.md §1.2)", () => {
    const a = frontmatterToJS(
      parseFrontmatter(readFileSync(resolve(FIXTURE_DIR, "quoted-description-collision-a.md"), "utf8")),
    );
    const b = frontmatterToJS(
      parseFrontmatter(readFileSync(resolve(FIXTURE_DIR, "quoted-description-collision-b.md"), "utf8")),
    );
    expect(a?.name).toBe(b?.name);
    expect(a?.description).not.toBe(b?.description);
  });
});

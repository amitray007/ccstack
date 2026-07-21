import { describe, expect, test } from "bun:test";
import { detectFormatting, setJSONPath, deleteJSONPath, tolerantParseJSON } from "./jsonc-edit";

describe("detectFormatting", () => {
  test("detects 2-space indent and LF (the observed real-file convention)", () => {
    const src = '{\n  "a": 1\n}\n';
    expect(detectFormatting(src)).toEqual({
      eol: "\n",
      insertSpaces: true,
      tabSize: 2,
      hasTrailingNewline: true,
    });
  });

  test("detects CRLF", () => {
    const src = '{\r\n  "a": 1\r\n}\r\n';
    expect(detectFormatting(src).eol).toBe("\r\n");
  });

  test("detects tab indent", () => {
    const src = '{\n\t"a": 1\n}\n';
    const f = detectFormatting(src);
    expect(f.insertSpaces).toBe(false);
  });

  test("detects absent trailing newline (the .caudex-backup real-world case)", () => {
    const src = '{"a":1,"b":2}';
    expect(detectFormatting(src).hasTrailingNewline).toBe(false);
  });
});

describe("setJSONPath — minimal mutation, byte-faithful elsewhere", () => {
  test("adding a nested key preserves every untouched key's formatting", () => {
    const src = `{
  "permissions": {
    "allow": []
  },
  "someUnknownFutureKey": {
    "nested": true,
    "arr": [1, 2, 3]
  }
}
`;
    const out = setJSONPath(src, ["skillOverrides", "review"], "off");
    // untouched region survives byte-for-byte
    expect(out).toContain('"permissions": {\n    "allow": []\n  }');
    expect(out).toContain('"someUnknownFutureKey": {\n    "nested": true,\n    "arr": [1, 2, 3]\n  }');
    expect(tolerantParseJSON(out).value).toEqual({
      permissions: { allow: [] },
      someUnknownFutureKey: { nested: true, arr: [1, 2, 3] },
      skillOverrides: { review: "off" },
    });
  });

  test("overwriting an existing value only touches that value's byte range", () => {
    const src = '{\n  "skillOverrides": {\n    "review": "off",\n    "deploy": "off"\n  }\n}\n';
    const out = setJSONPath(src, ["skillOverrides", "review"], "on");
    expect(out).toContain('"deploy": "off"'); // untouched sibling survives
    expect(tolerantParseJSON(out).value).toEqual({
      skillOverrides: { review: "on", deploy: "off" },
    });
  });

  test("create-if-missing: empty source produces a minimal valid file", () => {
    const out = setJSONPath("", ["skillOverrides", "review"], "off");
    expect(tolerantParseJSON(out).value).toEqual({ skillOverrides: { review: "off" } });
    expect(out.length).toBeGreaterThan(0);
  });

  test("matches the source's own indent width instead of imposing a house style", () => {
    const tabSrc = '{\n\t"a": 1\n}\n';
    const out = setJSONPath(tabSrc, ["b"], 2);
    expect(out).toBe('{\n\t"a": 1,\n\t"b": 2\n}\n');
  });

  test("preserves absence of a trailing newline", () => {
    const src = '{"a":1}';
    const out = setJSONPath(src, ["b"], 2);
    expect(out.endsWith("\n")).toBe(false);
  });

  test("preserves presence of a trailing newline", () => {
    const src = '{"a":1}\n';
    const out = setJSONPath(src, ["b"], 2);
    expect(out.endsWith("\n")).toBe(true);
  });

  test("does not corrupt a file containing comments and a trailing comma", () => {
    const src = `{
  // a leading comment
  "permissions": { "allow": [] }, // trailing comment
  "skillOverrides": { "real-skill": "off" },
}
`;
    const out = setJSONPath(src, ["skillOverrides", "new-skill"], "off");
    expect(out).toContain("// a leading comment");
    expect(out).toContain("// trailing comment");
    expect(tolerantParseJSON(out).errors).toEqual([]);
    expect(tolerantParseJSON(out).value).toEqual({
      permissions: { allow: [] },
      skillOverrides: { "real-skill": "off", "new-skill": "off" },
    });
  });
});

describe("deleteJSONPath — removal is a distinct state from writing a sentinel", () => {
  test("deletes the key entirely, not set-to-undefined/null", () => {
    const src = '{\n  "skillOverrides": {\n    "review": "off",\n    "deploy": "on"\n  }\n}\n';
    const out = deleteJSONPath(src, ["skillOverrides", "review"]);
    expect(out).not.toContain("review");
    expect(tolerantParseJSON(out).value).toEqual({ skillOverrides: { deploy: "on" } });
  });

  test("deleting the last key in an object leaves an empty object, not a missing parent", () => {
    const src = '{\n  "skillOverrides": {\n    "review": "off"\n  }\n}\n';
    const out = deleteJSONPath(src, ["skillOverrides", "review"]);
    expect(tolerantParseJSON(out).value).toEqual({ skillOverrides: {} });
  });
});

describe("tolerantParseJSON", () => {
  test("parses strict JSON with zero errors", () => {
    const { value, errors } = tolerantParseJSON('{"a":1}');
    expect(errors).toEqual([]);
    expect(value).toEqual({ a: 1 });
  });

  test("tolerates comments and trailing commas without throwing", () => {
    const { value, errors } = tolerantParseJSON('{\n  // comment\n  "a": 1,\n}\n');
    expect(errors).toEqual([]);
    expect(value).toEqual({ a: 1 });
  });
});

/**
 * REGRESSION — docs/bugs/w1-reformat-defect.md
 *
 * Writing one key used to reformat every OTHER key in the file: a hand-written
 * `"permissions": { "allow": ["x"] }` came back expanded across four lines. These files are
 * committed to users' repos, so an unintended reformat is a noisy diff we cannot justify.
 *
 * The original tests missed it because their fixtures were already written in the expanded
 * style the formatter emits, so a reformat was invisible. Every fixture below is deliberately
 * COMPACT, and the assertions are on exact bytes of the untouched region — a parsed round-trip
 * would hide precisely what is being lost.
 */
describe("forward-compat: untouched keys keep their exact formatting", () => {
  const COMPACT_SIBLING = '"permissions": { "allow": ["Bash(git *)"] }';

  test("a compact sibling survives byte-identical through a write", () => {
    const src = `{\n  "model": "opus",\n  ${COMPACT_SIBLING}\n}\n`;
    const out = setJSONPath(src, ["skillOverrides", "real-skill"], "off");
    expect(out).toContain(COMPACT_SIBLING);
    expect(out).toContain('"model": "opus"');
  });

  test("comment, unknown key and compact sibling all survive together", () => {
    const src = `{\n  // keep me\n  "unknownFutureKey": { "nested": true },\n  ${COMPACT_SIBLING}\n}\n`;
    const out = setJSONPath(src, ["skillOverrides", "s"], "name-only");
    expect(out).toContain("// keep me");
    expect(out).toContain('"unknownFutureKey": { "nested": true }');
    expect(out).toContain(COMPACT_SIBLING);
  });

  test("the inserted key is itself indented, not jammed onto the previous line", () => {
    const src = `{\n  "a": 1\n}\n`;
    const out = setJSONPath(src, ["skillOverrides", "s"], "off");
    expect(out).not.toContain('1,"skillOverrides"'); // the pre-fix failure mode
    expect(out).toContain('\n  "skillOverrides": {');
  });

  test("indent style is matched, not imposed", () => {
    const fourSpace = `{\n    "a": { "x": 1 }\n}\n`;
    expect(setJSONPath(fourSpace, ["k", "s"], "off")).toContain('\n    "k": {');

    const tabbed = `{\n\t"a": { "x": 1 }\n}\n`;
    expect(setJSONPath(tabbed, ["k", "s"], "off")).toContain('\n\t"k": {');
  });

  test("CRLF files stay CRLF and keep their compact siblings", () => {
    const src = `{\r\n  "a": { "x": 1 }\r\n}\r\n`;
    const out = setJSONPath(src, ["k", "s"], "off");
    expect(out).toContain("\r\n");
    expect(out).toContain('"a": { "x": 1 }');
  });

  test("deleting a key leaves other keys untouched", () => {
    const src = `{\n  "skillOverrides": { "s": "off" },\n  ${COMPACT_SIBLING}\n}\n`;
    const out = deleteJSONPath(src, ["skillOverrides", "s"]);
    expect(out).toContain(COMPACT_SIBLING);
    expect(out).not.toContain('"s": "off"');
  });

  test("create-from-empty still produces a formatted document", () => {
    const out = setJSONPath("", ["skillOverrides", "s"], "off");
    expect(out).toContain('"skillOverrides"');
    expect(JSON.parse(out)).toEqual({ skillOverrides: { s: "off" } });
  });
});

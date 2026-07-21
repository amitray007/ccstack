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

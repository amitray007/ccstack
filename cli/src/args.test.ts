import { describe, expect, test } from "bun:test";
import { parseArgs, ArgParseError } from "./args";

describe("parseArgs", () => {
  test("parses --claude-dir", () => {
    expect(parseArgs(["--claude-dir", "/fixture/dir"]).claudeDir).toBe("/fixture/dir");
  });

  test("parses --port as a number", () => {
    expect(parseArgs(["--port", "9999"]).port).toBe(9999);
  });

  test("rejects a non-numeric --port", () => {
    expect(() => parseArgs(["--port", "abc"])).toThrow(ArgParseError);
  });

  test("rejects an out-of-range --port", () => {
    expect(() => parseArgs(["--port", "0"])).toThrow(ArgParseError);
    expect(() => parseArgs(["--port", "70000"])).toThrow(ArgParseError);
  });

  test("parses --no-open, --version, --help as flags", () => {
    const args = parseArgs(["--no-open", "--version", "--help"]);
    expect(args.noOpen).toBe(true);
    expect(args.version).toBe(true);
    expect(args.help).toBe(true);
  });

  test("defaults to false/undefined with no args", () => {
    const args = parseArgs([]);
    expect(args.claudeDir).toBeUndefined();
    expect(args.port).toBeUndefined();
    expect(args.noOpen).toBe(false);
  });

  test("rejects unknown arguments", () => {
    expect(() => parseArgs(["--bogus"])).toThrow(ArgParseError);
  });

  test("--claude-dir without a value throws", () => {
    expect(() => parseArgs(["--claude-dir"])).toThrow(ArgParseError);
  });
});

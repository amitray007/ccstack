import { describe, expect, test } from "bun:test";
import { parseArgs, ArgParseError, HELP_TEXT } from "./args";

describe("parseArgs", () => {
  test("defaults to background start", () => {
    expect(parseArgs([])).toMatchObject({
      command: "start",
      noOpen: false,
      json: false,
    });
  });

  test("accepts Tracks-style web lifecycle aliases", () => {
    expect(parseArgs(["web"]).command).toBe("start");
    expect(parseArgs(["web", "start"]).command).toBe("start");
    expect(parseArgs(["web", "status"]).command).toBe("status");
    expect(parseArgs(["web", "stop"]).command).toBe("stop");
  });

  test("parses foreground serve and lifecycle commands", () => {
    expect(parseArgs(["serve"]).command).toBe("serve");
    expect(parseArgs(["status", "--json"])).toMatchObject({ command: "status", json: true });
    expect(parseArgs(["stop"]).command).toBe("stop");
    expect(parseArgs(["doctor"]).command).toBe("doctor");
  });

  test("parses config root, port, and browser options", () => {
    expect(parseArgs([
      "start",
      "--claude-dir",
      "/fixture/dir",
      "--port",
      "9999",
      "--no-open",
    ])).toMatchObject({
      command: "start",
      claudeDir: "/fixture/dir",
      port: 9999,
      noOpen: true,
    });
  });

  test("supports short help and version aliases", () => {
    expect(parseArgs(["-h"]).help).toBe(true);
    expect(parseArgs(["-V"]).version).toBe(true);
    expect(parseArgs(["help"]).help).toBe(true);
    expect(HELP_TEXT).toStartWith("ccstack —");
  });

  test("accepts Bun's argument separator", () => {
    expect(parseArgs(["--", "status"]).command).toBe("status");
  });

  test("rejects invalid ports", () => {
    expect(() => parseArgs(["--port", "abc"])).toThrow(ArgParseError);
    expect(() => parseArgs(["--port", "0"])).toThrow(ArgParseError);
    expect(() => parseArgs(["--port", "70000"])).toThrow(ArgParseError);
  });

  test("rejects command-specific option misuse", () => {
    expect(() => parseArgs(["status", "--port", "9000"])).toThrow("--port is not valid");
    expect(() => parseArgs(["stop", "--no-open"])).toThrow("--no-open is not valid");
    expect(() => parseArgs(["serve", "--json"])).toThrow("--json is not valid");
  });

  test("rejects unknown commands and options", () => {
    expect(() => parseArgs(["launch"])).toThrow(ArgParseError);
    expect(() => parseArgs(["--bogus"])).toThrow(ArgParseError);
  });

  test("requires option values", () => {
    expect(() => parseArgs(["--claude-dir"])).toThrow(ArgParseError);
    expect(() => parseArgs(["--port"])).toThrow(ArgParseError);
  });
});

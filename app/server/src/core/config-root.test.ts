import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { resolveConfigRoot, isNonDefaultRoot } from "./config-root";

describe("resolveConfigRoot", () => {
  test("--claude-dir wins over every env var", () => {
    const root = resolveConfigRoot({
      cliFlag: "/fixture/cli-dir",
      env: { CCSTACK_CLAUDE_DIR: "/fixture/ccstack-env", CLAUDE_CONFIG_DIR: "/fixture/cc-env" },
    });
    expect(root).toMatchObject({ path: "/fixture/cli-dir", source: "cli-flag" });
  });

  test("CCSTACK_CLAUDE_DIR wins over CLAUDE_CONFIG_DIR", () => {
    const root = resolveConfigRoot({
      env: { CCSTACK_CLAUDE_DIR: "/fixture/ccstack-env", CLAUDE_CONFIG_DIR: "/fixture/cc-env" },
    });
    expect(root).toMatchObject({ path: "/fixture/ccstack-env", source: "ccstack-env" });
  });

  test("CLAUDE_CONFIG_DIR wins over the default", () => {
    const root = resolveConfigRoot({ env: { CLAUDE_CONFIG_DIR: "/fixture/cc-env" } });
    expect(root).toMatchObject({ path: "/fixture/cc-env", source: "claude-config-dir-env" });
  });

  test("falls back to ~/.claude when nothing is set", () => {
    const root = resolveConfigRoot({ env: {}, homedirFn: () => "/home/fixture-user" });
    expect(root).toEqual({
      path: "/home/fixture-user/.claude",
      source: "default",
      homeDir: "/home/fixture-user",
    });
  });

  test("all three non-default resolution paths agree when pointed at the same fixture dir", () => {
    const viaCli = resolveConfigRoot({ cliFlag: "/fixture/shared", env: {} });
    const viaCcstackEnv = resolveConfigRoot({ env: { CCSTACK_CLAUDE_DIR: "/fixture/shared" } });
    const viaClaudeEnv = resolveConfigRoot({ env: { CLAUDE_CONFIG_DIR: "/fixture/shared" } });
    expect(viaCli.path).toBe("/fixture/shared");
    expect(viaCcstackEnv.path).toBe("/fixture/shared");
    expect(viaClaudeEnv.path).toBe("/fixture/shared");
  });

  test("normalizes relative config roots to absolute paths", () => {
    expect(resolveConfigRoot({ cliFlag: "./fixtures/user", env: {} }).path)
      .toBe(resolve("./fixtures/user"));
  });

  test("isNonDefaultRoot", () => {
    const homeDir = "/home/fixture-user";
    expect(isNonDefaultRoot({ path: "/x", source: "default", homeDir })).toBe(false);
    expect(isNonDefaultRoot({ path: "/x", source: "cli-flag", homeDir })).toBe(true);
    expect(isNonDefaultRoot({ path: "/x", source: "ccstack-env", homeDir })).toBe(true);
    expect(isNonDefaultRoot({ path: "/x", source: "claude-config-dir-env", homeDir })).toBe(true);
  });
});

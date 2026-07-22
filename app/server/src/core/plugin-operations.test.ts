import { describe, expect, test } from "bun:test";
import { pluginOperationArgs } from "./plugin-operations";

describe("plugin operation command construction", () => {
  test("installs into the exact requested scope", () => {
    expect(pluginOperationArgs({
      action: "install",
      pluginId: "tool@marketplace",
      scope: "local",
      userDir: "/tmp/claude",
      projectDir: "/tmp/project",
    })).toEqual([
      "claude",
      "plugin",
      "install",
      "tool@marketplace",
      "--scope",
      "local",
    ]);
  });

  test("uses an argv array with the fully qualified id and exact scope", () => {
    expect(pluginOperationArgs({
      action: "update",
      pluginId: "tool@marketplace",
      scope: "project",
      userDir: "/tmp/claude",
      projectDir: "/tmp/project",
    })).toEqual([
      "claude",
      "plugin",
      "update",
      "tool@marketplace",
      "--scope",
      "project",
    ]);
  });

  test("keeps uninstall data by default and never adds prune", () => {
    const args = pluginOperationArgs({
      action: "uninstall",
      pluginId: "tool@marketplace",
      scope: "user",
      userDir: "/tmp/claude",
    });
    expect(args).toContain("--keep-data");
    expect(args).not.toContain("--prune");
    expect(args).not.toContain("--yes");
  });

  test("omits keep-data only after an explicit choice", () => {
    expect(pluginOperationArgs({
      action: "uninstall",
      pluginId: "tool@marketplace",
      scope: "local",
      userDir: "/tmp/claude",
      projectDir: "/tmp/project",
      keepData: false,
    })).not.toContain("--keep-data");
  });
});

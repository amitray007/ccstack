import { describe, expect, test } from "bun:test";
import {
  addCommonCredentialProtection,
  asSandboxObject,
  commonCredentialCoverage,
  permissionSandboxEffects,
  resolveSandboxPath,
  sandboxFindings,
  setSandboxStringList,
  unknownSandboxFields,
} from "./sandbox-safety";
import type { PermissionRuleItem } from "./permissions-api";

describe("sandbox safety helpers", () => {
  test("guided list edits preserve unknown and advanced fields", () => {
    const original = {
      enabled: true,
      ripgrep: { command: "rg" },
      network: { httpProxyPort: 8080, futureOption: "keep" },
    };
    const next = setSandboxStringList(original, "network", "allowedDomains", ["example.com"]);
    expect(next).toEqual({
      enabled: true,
      ripgrep: { command: "rg" },
      network: {
        httpProxyPort: 8080,
        futureOption: "keep",
        allowedDomains: ["example.com"],
      },
    });
    expect(original).not.toHaveProperty("network.allowedDomains");
  });

  test("common credential hardening is additive and idempotent", () => {
    const original = {
      credentials: {
        files: [{ path: "~/.custom", mode: "deny", note: "preserve" }],
      },
    };
    const once = addCommonCredentialProtection(original);
    const twice = addCommonCredentialProtection(once);
    expect(twice).toEqual(once);
    expect(twice.credentials).toHaveProperty("files");
    const coverage = commonCredentialCoverage(twice);
    expect(coverage.protectedFiles).toEqual(["~/.ssh", "~/.aws/credentials"]);
    expect(coverage.protectedEnvVars).toHaveLength(4);
  });

  test("findings identify the main escape and credential gaps", () => {
    const findings = sandboxFindings(asSandboxObject({
      enabled: true,
      excludedCommands: ["docker"],
      network: { allowUnixSockets: ["*"] },
    }));
    expect(findings.map((finding) => finding.title)).toContain("Unsandboxed escape hatch remains available");
    expect(findings.map((finding) => finding.title)).toContain("1 excluded command");
    expect(findings.map((finding) => finding.title)).toContain("All Unix sockets are allowed");
    expect(findings.map((finding) => finding.title)).toContain("Common credentials are not fully protected");
  });

  test("permission effects include only active rules that alter the sandbox", () => {
    const rule = (
      bucket: PermissionRuleItem["bucket"],
      value: string,
      active = true,
    ): PermissionRuleItem => ({
      id: `${bucket}:${value}`,
      bucket,
      rule: value,
      source: "projectSettings",
      sourceLabel: "Project",
      index: 0,
      editable: true,
      active,
      issues: [],
    });
    expect(permissionSandboxEffects([
      rule("allow", "Edit(src/**)"),
      rule("deny", "Read(~/.ssh/**)"),
      rule("allow", "WebFetch(domain:example.com)"),
      rule("allow", "Bash(npm test)"),
      rule("deny", "Edit(.env)", false),
    ])).toEqual([
      expect.objectContaining({ kind: "write-allow", value: "src/**" }),
      expect.objectContaining({ kind: "read-deny", value: "~/.ssh/**" }),
      expect.objectContaining({ kind: "domain-allow", value: "example.com" }),
    ]);
  });

  test("sandbox paths resolve with sandbox-specific source semantics", () => {
    const userSettings = "/Users/maverick/.claude/settings.json";
    const projectSettings = "/code/project/.claude/settings.json";
    expect(resolveSandboxPath("/tmp/build", projectSettings, "project", "/code/project"))
      .toBe("/tmp/build");
    expect(resolveSandboxPath("~/.ssh", projectSettings, "project", "/code/project", "/home/tester"))
      .toBe("/home/tester/.ssh");
    expect(resolveSandboxPath("~/secrets", userSettings, "user"))
      .toBe("/Users/maverick/secrets");
    expect(resolveSandboxPath("./output", projectSettings, "project", "/code/project"))
      .toBe("/code/project/output");
    expect(resolveSandboxPath("output", userSettings, "user"))
      .toBe("/Users/maverick/.claude/output");
  });

  test("unknown fields are surfaced without treating supported advanced fields as unknown", () => {
    expect(unknownSandboxFields({
      enabled: true,
      ripgrep: { command: "rg" },
      network: { httpProxyPort: 8080, futureOption: true },
    })).toEqual(["ripgrep", "network.futureOption"]);
  });
});

import { describe, expect, test } from "bun:test";
import {
  RELEASE_TARGETS,
  artifactName,
  assertReleaseVersion,
  parseChecksums,
  renderHomebrewFormula,
} from "./release-tools";

describe("release tooling", () => {
  test("accepts only matching semantic versions", () => {
    expect(() => assertReleaseVersion("1.2.3", "1.2.3")).not.toThrow();
    expect(() => assertReleaseVersion("v1.2.3", "v1.2.3")).toThrow("Invalid release version");
    expect(() => assertReleaseVersion("1.2.4", "1.2.3")).toThrow("does not match");
  });

  test("parses strict checksum manifests", () => {
    const checksum = "a".repeat(64);
    expect(parseChecksums(`${checksum}  ccstack-1.2.3-darwin-arm64.tar.gz\n`).get(
      "ccstack-1.2.3-darwin-arm64.tar.gz",
    )).toBe(checksum);
    expect(() => parseChecksums(`${checksum} ccstack.tar.gz\n`)).toThrow(
      "Invalid SHA256SUMS line",
    );
    expect(() => parseChecksums(`${checksum}  nested/ccstack.tar.gz\n`)).toThrow(
      "Invalid SHA256SUMS line",
    );
    expect(() => parseChecksums(
      `${checksum}  ccstack.tar.gz\n${"b".repeat(64)}  ccstack.tar.gz\n`,
    )).toThrow("Duplicate checksum entry");
  });

  test("renders every platform checksum into the formula", () => {
    const version = "1.2.3";
    const checksums = new Map(
      RELEASE_TARGETS.map((target, index) => [
        artifactName(version, target),
        String(index + 1).repeat(64),
      ]),
    );
    const template = RELEASE_TARGETS.map((target) => {
      const key = `${target.slug.toUpperCase().replaceAll("-", "_")}_SHA256`;
      return `${target.slug} {{${key}}}`;
    }).join("\n") + "\nversion {{VERSION}}\ntag {{TAG}}\n";

    const rendered = renderHomebrewFormula(template, version, checksums);
    expect(rendered).toContain("darwin-arm64 " + "1".repeat(64));
    expect(rendered).toContain("linux-x64 " + "4".repeat(64));
    expect(rendered).toContain("version 1.2.3");
    expect(rendered).toContain("tag ccstack-v1.2.3");
    expect(rendered).not.toContain("{{");
  });

  test("rejects an incomplete checksum manifest", () => {
    expect(() => renderHomebrewFormula("{{DARWIN_ARM64_SHA256}}", "1.2.3", new Map()))
      .toThrow("Missing checksum");
  });
});
